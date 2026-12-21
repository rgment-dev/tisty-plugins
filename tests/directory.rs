use std::collections::BTreeMap;

use jiff::Timestamp;
use tisty_directory::index::{address, entries, read, signed as indexed, withdrawals};
use tisty_directory::key::{CERTIFICATE, KEY, Signer, made};
use tisty_directory::package::{Contents, admitted, facts, packed, zipped};
use tisty_directory::sign::{Checked, signed};
use tisty_plugin::archive::{LIMITS, contents};
use tisty_plugin::directory::{delivered, opened};
use tisty_plugin::package::{LISTING, Package, sha256};
use tisty_plugin::trust::{Level, Provenance, Roots, reviewed};
use tisty_plugin::{Refusal, manifest};

const REPOSITORY: &str = "rgdevment/tisty-plugins";

/// A key made for one test and forgotten with it.
fn thrown_away() -> Signer {
    let folder = tempfile::tempdir().unwrap();
    made(folder.path(), Timestamp::now()).unwrap();
    let kept =
        |name: &str| std::fs::read_to_string(folder.path().join(format!("{name}.txt"))).unwrap();
    Signer::read(&kept(KEY), &kept(CERTIFICATE)).unwrap()
}

fn written(id: &str, version: &str, license: &str, permissions: &str) -> Vec<u8> {
    format!(
        r#"{{"id":"{id}","name":"Kanban","version":"{version}","api":"1.0.0","description":"A board.",
        "author":{{"name":"Ana","url":"https://example.com"}},"repository":"https://github.com/ana/kanban",
        "license":"{license}","tisty":">=1.60.0","platforms":["windows","macos"],
        "permissions":[{permissions}],"contributes":{{}}}}"#
    )
    .into_bytes()
}

fn files(manifest: &[u8]) -> Contents {
    BTreeMap::from([
        ("manifest.json".to_owned(), manifest.to_vec()),
        ("app.js".to_owned(), b"export {};".to_vec()),
    ])
}

struct Case {
    manifest: Vec<u8>,
    bytes: Vec<u8>,
    sha256: String,
}

fn case(id: &str, version: &str, permissions: &str) -> Case {
    let manifest = written(id, version, "MIT", permissions);
    let bytes = zipped(&files(&manifest)).unwrap();
    Case {
        sha256: sha256(&bytes),
        manifest,
        bytes,
    }
}

impl Case {
    fn checked(&self) -> Checked<'_> {
        Checked {
            sha256: &self.sha256,
            manifest: &self.manifest,
            review: None,
            approved: false,
            maker: tisty_directory::MAKER_ROOT,
        }
    }

    fn signed(&self, signer: &Signer) -> Vec<u8> {
        signed(&self.bytes, &self.checked(), signer).unwrap()
    }
}

fn roots(signer: &Signer) -> Roots<'_> {
    Roots {
        maker: tisty_directory::MAKER_ROOT,
        directory: signer.root(),
    }
}

const NETWORK: &str =
    r#"{"id":"network","required":true,"why":"Fetch the board.","hosts":["example.com"]}"#;
const PROCESSES: &str = r#"{"id":"processes.run","required":true,"why":"Run it."}"#;

#[test]
fn the_app_reads_the_index_and_installs_what_it_names_as_listed() {
    let signer = thrown_away();
    let package = case("kanban-board", "1.0.0", "").signed(&signer);
    let packages = vec![package.clone()];
    let named = entries(&packages, &[], REPOSITORY, roots(&signer)).unwrap();

    let index = indexed(named, None, &packages, 1_000, &signer)
        .unwrap()
        .unwrap();

    let directory = opened(&index, signer.root(), &[], None).unwrap();
    let entry = &directory.entries[0];
    assert_eq!(directory.issued, 1_000);
    assert_eq!(
        (entry.id.as_str(), entry.version.as_str()),
        ("kanban-board", "1.0.0")
    );
    assert_eq!(entry.zip, address(REPOSITORY, "kanban-board", "1.0.0"));
    assert!(delivered(entry, &package));
    let admission = admitted(&package, roots(&signer)).unwrap();
    assert_eq!(admission.provenance(), Provenance::Listed);
}

#[test]
fn an_index_signed_by_another_root_is_refused() {
    let (signer, other) = (thrown_away(), thrown_away());
    let packages = vec![case("kanban-board", "1.0.0", "").signed(&signer)];
    let named = entries(&packages, &[], REPOSITORY, roots(&signer)).unwrap();
    let index = indexed(named, None, &packages, 1_000, &signer)
        .unwrap()
        .unwrap();

    assert!(read(&index, other.root(), &packages).is_err());
}

#[test]
fn a_package_another_root_listed_stops_the_index() {
    let (signer, other) = (thrown_away(), thrown_away());
    let packages = vec![case("kanban-board", "1.0.0", "").signed(&other)];

    assert!(entries(&packages, &[], REPOSITORY, roots(&signer)).is_err());
}

#[test]
fn a_package_other_than_the_one_checked_is_not_signed() {
    let signer = thrown_away();
    let (one, other) = (
        case("kanban-board", "1.0.0", ""),
        case("kanban-board", "1.0.1", ""),
    );

    let why = signed(&other.bytes, &one.checked(), &signer).unwrap_err();

    assert!(why.contains("the one checked was"), "{why}");
}

#[test]
fn a_manifest_other_than_the_one_merged_is_not_signed() {
    let signer = thrown_away();
    let (built, merged) = (
        case("kanban-board", "1.0.0", NETWORK),
        case("kanban-board", "1.0.0", ""),
    );
    let checked = Checked {
        manifest: &merged.manifest,
        approved: true,
        ..built.checked()
    };

    let why = signed(&built.bytes, &checked, &signer).unwrap_err();

    assert!(why.contains("not the one merged"), "{why}");
}

#[test]
fn a_risky_permission_waits_for_an_approval() {
    let signer = thrown_away();
    let risky = case("kanban-board", "1.0.0", NETWORK);

    let why = signed(&risky.bytes, &risky.checked(), &signer).unwrap_err();
    assert!(why.contains("nobody approved it"), "{why}");

    let approved = Checked {
        approved: true,
        ..risky.checked()
    };
    assert!(signed(&risky.bytes, &approved, &signer).is_ok());
}

#[test]
fn a_critical_permission_needs_the_makers_review_besides_the_approval() {
    let (signer, maker) = (thrown_away(), thrown_away());
    let critical = case("kanban-board", "1.0.0", PROCESSES);
    let approved = Checked {
        approved: true,
        maker: maker.root(),
        ..critical.checked()
    };

    let why = signed(&critical.bytes, &approved, &signer).unwrap_err();
    assert!(
        why.contains(&facts(&critical.bytes).unwrap().print),
        "{why}"
    );

    let package = Package::from_contents(files(&critical.manifest)).unwrap();
    let said = manifest::read(&critical.manifest).unwrap();
    let review = reviewed(
        &maker.key,
        &maker.certificate,
        Level::Reviewed,
        &said,
        &package,
    )
    .unwrap();
    let review = serde_json::to_vec(&review).unwrap();
    let with = Checked {
        review: Some(&review),
        ..approved
    };
    assert!(signed(&critical.bytes, &with, &signer).is_ok());
}

#[test]
fn an_id_of_tistys_own_is_not_signed_without_its_review() {
    let signer = thrown_away();
    let posing = case("cerebro", "9.0.0", "");

    let why = signed(&posing.bytes, &posing.checked(), &signer).unwrap_err();

    assert!(why.contains("belongs to a plugin of Tisty"), "{why}");
}

#[test]
fn a_license_off_the_list_is_not_packed() {
    let folder = tempfile::tempdir().unwrap();
    let manifest = written("kanban-board", "1.0.0", "WTFPL", "");
    std::fs::write(folder.path().join("manifest.json"), manifest).unwrap();

    let why = packed(folder.path()).unwrap_err();

    assert_eq!(why, Refusal::BadLicense("WTFPL".into()).to_string());
}

#[test]
fn a_package_past_two_megabytes_is_not_packed() {
    let folder = tempfile::tempdir().unwrap();
    std::fs::write(
        folder.path().join("manifest.json"),
        written("kanban-board", "1.0.0", "MIT", ""),
    )
    .unwrap();
    // Bytes no compression makes smaller.
    let noise: Vec<u8> = (0u32..70_000)
        .flat_map(|at| sha256(&at.to_le_bytes()).into_bytes())
        .collect();
    let noise: Vec<u8> = noise
        .chunks(2)
        .map(|two| u8::from_str_radix(std::str::from_utf8(two).unwrap(), 16).unwrap())
        .collect();
    std::fs::write(folder.path().join("noise.bin"), noise).unwrap();

    let why = packed(folder.path()).unwrap_err();

    assert_eq!(why, Refusal::ArchiveTooBig("package").to_string());
}

#[test]
fn a_build_that_brings_a_seal_is_not_packed() {
    let folder = tempfile::tempdir().unwrap();
    std::fs::write(
        folder.path().join("manifest.json"),
        written("kanban-board", "1.0.0", "MIT", ""),
    )
    .unwrap();
    std::fs::write(folder.path().join("Listing.json"), "{}").unwrap();

    assert!(
        packed(folder.path())
            .unwrap_err()
            .contains("only Tisty adds")
    );
}

#[cfg(unix)]
#[test]
fn a_link_in_the_build_is_refused_and_never_read() {
    let folder = tempfile::tempdir().unwrap();
    std::fs::write(
        folder.path().join("manifest.json"),
        written("kanban-board", "1.0.0", "MIT", ""),
    )
    .unwrap();
    std::os::unix::fs::symlink("/etc/hostname", folder.path().join("words.txt")).unwrap();

    assert!(
        packed(folder.path())
            .unwrap_err()
            .contains("not a plain file")
    );
    let link = folder.path().join("linked");
    std::os::unix::fs::symlink(folder.path(), &link).unwrap();
    assert!(packed(&link).unwrap_err().contains("not a folder"));
}

#[test]
fn the_same_files_make_the_same_package() {
    let files = files(&written("kanban-board", "1.0.0", "MIT", ""));

    assert_eq!(zipped(&files).unwrap(), zipped(&files).unwrap());
}

#[test]
fn the_seal_travels_in_the_package_and_leaves_its_files_as_they_were() {
    let signer = thrown_away();
    let one = case("kanban-board", "1.0.0", "");

    let mut inside = contents(&one.signed(&signer), LIMITS).unwrap();

    assert!(inside.remove(LISTING).is_some());
    assert_eq!(inside, files(&one.manifest));
}

#[test]
fn the_index_offers_the_newest_version_that_was_not_withdrawn() {
    let signer = thrown_away();
    let packages: Vec<Vec<u8>> = ["1.9.0", "1.10.0", "1.2.0"]
        .iter()
        .map(|version| case("kanban-board", version, "").signed(&signer))
        .collect();
    let offered = |withdrawn: &str| {
        let withdrawn = withdrawals(withdrawn.as_bytes()).unwrap();
        entries(&packages, &withdrawn, REPOSITORY, roots(&signer))
            .unwrap()
            .into_iter()
            .map(|one| one.version)
            .collect::<Vec<_>>()
    };
    let withdrawn = |versions: &str| {
        format!(
            r#"[{{"id":"kanban-board","versions":{versions},"reason":"security","why":"It sent notes away.","on":"2026-12-21"}}]"#
        )
    };

    assert_eq!(offered("[]"), ["1.10.0"]);
    assert_eq!(offered(&withdrawn(r#"["1.10.0"]"#)), ["1.9.0"]);
    assert!(offered(&withdrawn(r#"["*"]"#)).is_empty());
}

#[test]
fn a_package_that_is_not_offered_cannot_stop_the_index() {
    let (signer, other) = (thrown_away(), thrown_away());
    // Sealed by a root that is not this one, as good as one that newer rules refuse.
    let (old, good) = (
        case("kanban-board", "1.0.0", ""),
        case("other-one", "1.0.0", ""),
    );
    let packages = vec![old.signed(&other), good.signed(&signer)];
    let offered = |packages: &[Vec<u8>], withdrawn: &str| {
        let withdrawn = withdrawals(withdrawn.as_bytes()).unwrap();
        entries(packages, &withdrawn, REPOSITORY, roots(&signer)).map(|all| all.len())
    };

    assert!(offered(&packages, "[]").is_err());
    let gone = r#"[{"id":"kanban-board","versions":["1.0.0"],"reason":"security","why":"x","on":"2026-12-21"}]"#;
    assert_eq!(offered(&packages, gone), Ok(1));
    let replaced = [
        packages,
        vec![case("kanban-board", "1.0.1", "").signed(&signer)],
    ]
    .concat();
    assert_eq!(offered(&replaced, "[]"), Ok(2));
}

#[test]
fn a_withdrawal_says_what_why_and_when() {
    let without_why =
        r#"[{"id":"a-b","versions":["*"],"reason":"terms","why":" ","on":"2026-12-21"}]"#;
    let without_versions =
        r#"[{"id":"a-b","versions":[],"reason":"terms","why":"x","on":"2026-12-21"}]"#;
    let ranged =
        r#"[{"id":"a-b","versions":["1.x"],"reason":"terms","why":"x","on":"2026-12-21"}]"#;

    for said in [without_why, without_versions, ranged] {
        assert!(withdrawals(said.as_bytes()).is_err(), "{said}");
    }
    assert!(withdrawals(include_bytes!("../withdrawn.json")).is_ok());
}

#[test]
fn an_index_that_would_say_the_same_is_not_signed_again_and_a_new_one_is_always_later() {
    let signer = thrown_away();
    let mut packages = vec![case("kanban-board", "1.0.0", "").signed(&signer)];
    let named = |packages: &[Vec<u8>]| entries(packages, &[], REPOSITORY, roots(&signer)).unwrap();
    let first = indexed(named(&packages), None, &packages, 5_000, &signer)
        .unwrap()
        .unwrap();

    let again = indexed(named(&packages), Some(&first), &packages, 6_000, &signer).unwrap();
    assert!(again.is_none());

    packages.push(case("other-one", "1.0.0", "").signed(&signer));
    // A clock behind the last index would leave one the app refuses.
    let next = indexed(named(&packages), Some(&first), &packages, 10, &signer)
        .unwrap()
        .unwrap();
    assert!(opened(&next, signer.root(), &[], Some(5_000)).is_ok());
}

#[test]
fn an_index_is_signed_again_when_the_key_changes() {
    let folder = tempfile::tempdir().unwrap();
    let next = || {
        made(folder.path(), Timestamp::now()).unwrap();
        let kept = |name: &str| {
            std::fs::read_to_string(folder.path().join(format!("{name}.txt"))).unwrap()
        };
        Signer::read(&kept(KEY), &kept(CERTIFICATE)).unwrap()
    };
    let (leaked, new) = (next(), next());
    let packages = vec![case("kanban-board", "1.0.0", "").signed(&leaked)];
    let named = || entries(&packages, &[], REPOSITORY, roots(&new)).unwrap();
    let first = indexed(named(), None, &packages, 5_000, &leaked)
        .unwrap()
        .unwrap();

    let again = indexed(named(), Some(&first), &packages, 6_000, &new)
        .unwrap()
        .unwrap();

    let sealed: tisty_plugin::directory::Sealed = serde_json::from_slice(&again).unwrap();
    assert_eq!(sealed.signed.certificate, new.certificate);
}

#[test]
fn a_key_is_never_left_inside_a_repository() {
    let folder = tempfile::tempdir().unwrap();
    std::fs::create_dir(folder.path().join(".git")).unwrap();

    assert!(made(&folder.path().join("keys"), Timestamp::now()).is_err());
}

#[test]
fn a_second_key_answers_to_the_same_root() {
    let folder = tempfile::tempdir().unwrap();

    let first = made(folder.path(), Timestamp::now()).unwrap();
    let key = std::fs::read(folder.path().join(format!("{KEY}.txt"))).unwrap();
    let second = made(folder.path(), Timestamp::now()).unwrap();

    assert_eq!(first, second);
    assert_ne!(
        key,
        std::fs::read(folder.path().join(format!("{KEY}.txt"))).unwrap()
    );
}

#[test]
fn a_bad_key_is_told_without_repeating_it() {
    let good = thrown_away();
    let other = thrown_away();
    let certificate = serde_json::to_string(&good.certificate).unwrap();

    let why = Signer::read("not-the-secret", &certificate).err().unwrap();
    assert!(!why.contains("not-the-secret"));
    let folder = serde_json::to_string(&other.certificate).unwrap();
    assert!(Signer::read(&"A".repeat(43), &folder).is_err());
}
