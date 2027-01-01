use std::collections::BTreeMap;
use std::path::Path;
use std::sync::LazyLock;

use semver::Version;
use tempfile::TempDir;
use tisty_directory::index::{
    Listed, Published, Signed, address, offered, read, signed as indexed, withdrawals,
};
use tisty_directory::key::{Signer, made};
use tisty_directory::keys::{Change, Held, next, write_roots};
use tisty_directory::package::{Contents, admitted, packed, zipped};
use tisty_directory::sign::{Approved, Checked, sealed};
use tisty_plugin::abouts::Abouts;
use tisty_plugin::directory::{Index, Offer, Release, Shown, Withdrawn, delivered};
use tisty_plugin::package::sha256;
use tisty_plugin::runs::{Here, Platform};
use tisty_plugin::trust::Provenance;
use tisty_plugin::{RESERVED_IDS, Refusal};

const REPOSITORY: &str = "rgment-dev/tisty-plugins";
const NOW: u64 = 1_800_000_000;

struct Made {
    secrets: TempDir,
    first: TempDir,
    rotated: TempDir,
    leaked: TempDir,
    own: TempDir,
}

fn list(secrets: &Path, into: &Path, community: &str, revoke: &[&str], by: &str) {
    let revoke: Vec<String> = revoke.iter().map(|one| (*one).to_owned()).collect();
    let change = Change {
        community: Some((community, "2027-12-31".parse().unwrap())),
        officials: None,
        revoke: &revoke,
        by,
        now: NOW,
    };
    next(secrets, into, &change).unwrap();
}

static MADE: LazyLock<Made> = LazyLock::new(|| {
    let secrets = tempfile::tempdir().unwrap();
    for name in ["main", "spare", "community", "next", "officials", "other"] {
        made(secrets.path(), name, true).unwrap();
    }
    let started = || {
        let into = tempfile::tempdir().unwrap();
        write_roots(secrets.path(), into.path()).unwrap();
        std::fs::write(into.path().join("list.json"), "null").unwrap();
        list(secrets.path(), into.path(), "community", &[], "main");
        into
    };
    let (first, rotated, leaked) = (started(), started(), started());
    list(secrets.path(), rotated.path(), "next", &[], "main");
    list(
        secrets.path(),
        leaked.path(),
        "next",
        &["community"],
        "spare",
    );
    let own = started();
    let change = Change {
        community: None,
        officials: Some("officials"),
        ..nothing()
    };
    next(secrets.path(), own.path(), &change).unwrap();
    Made {
        secrets,
        first,
        rotated,
        leaked,
        own,
    }
});

fn held(at: &TempDir) -> Held {
    Held::at(at.path(), NOW).unwrap()
}

fn signer(name: &str) -> Signer {
    Signer::at(MADE.secrets.path(), name)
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
    of(written(id, version, "MIT", permissions))
}

fn of(manifest: Vec<u8>) -> Case {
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
            approved: None,
        }
    }

    fn approved(&self, by: Approved) -> Checked<'_> {
        Checked {
            approved: Some(by),
            ..self.checked()
        }
    }

    fn sealed(&self, held: &Held, by: &str) -> Result<Vec<u8>, String> {
        sealed(&self.bytes, &self.checked(), held, &signer(by))
    }

    fn published(self, held: &Held, by: &str) -> Published {
        let seal = self.sealed(held, by).unwrap();
        Published {
            name: "published.zip".to_owned(),
            zip: self.bytes,
            seal: Some(seal),
            listed: listed(),
        }
    }
}

fn listed() -> Option<Listed> {
    Some(Listed {
        author: "ana".to_owned(),
        on: "2026-12-24".to_owned(),
    })
}

fn one(version: &str) -> Published {
    case("kanban-board", version, "").published(&held(&MADE.first), "community")
}

fn index(
    published: &[Published],
    held: &Held,
    by: &str,
    previous: Option<&[u8]>,
) -> Option<Vec<u8>> {
    let mut offered = offered(published, &[], REPOSITORY, held);
    indexed(
        &mut offered,
        &[],
        previous,
        published,
        REPOSITORY,
        held,
        &signer(by),
    )
    .unwrap()
    .map(|one| one.directory)
}

const NETWORK: &str =
    r#"{"id":"network.fetch","required":true,"why":"Fetch the board.","hosts":["example.com"]}"#;
const PROCESSES: &str = r#"{"id":"processes.run","required":true,"why":"Run it."}"#;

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
fn the_app_reads_the_index_and_installs_what_it_names_as_listed() {
    let held = held(&MADE.first);
    let published = [one("1.0.0")];

    let index = index(&published, &held, "community", None).unwrap();

    let directory = read(&index, &published, &held).unwrap();
    let entry = &directory.entries[0];
    assert_eq!(directory.issued, NOW);
    assert_eq!(
        (entry.id.as_str(), entry.name.as_str()),
        ("kanban-board", "Kanban")
    );
    assert_eq!(entry.description.as_deref(), Some("A board."));
    let seal = published[0].seal.as_deref().unwrap();
    let admission = admitted(&published[0].zip, seal, held.trust()).unwrap();
    assert_eq!(admission.provenance(), Provenance::Listed);
    assert_eq!(
        entry.versions,
        [Release {
            version: "1.0.0".to_owned(),
            on: "2026-12-24".to_owned(),
            api: "1.0.0".to_owned(),
            tisty: ">=1.60.0".to_owned(),
            platforms: vec!["windows".to_owned(), "macos".to_owned()],
            permissions: Vec::new(),
            zip: address(REPOSITORY, "kanban-board", "1.0.0"),
            sha256: sha256(&published[0].zip),
            size: published[0].zip.len() as u64,
            print: admission.print().to_owned(),
        }]
    );
    assert!(delivered(&entry.versions[0], &published[0].zip));
}

#[test]
fn a_plugin_of_a_later_api_goes_beside_the_one_an_older_tisty_opens() {
    let held = held(&MADE.first);
    let text = String::from_utf8(written("kanban-board", "2.0.0", "MIT", "")).unwrap();
    let later = text
        .replace(r#""api":"1.0.0""#, r#""api":"1.1.0""#)
        .replace(">=1.60.0", ">=1.62.0");
    let published = [
        one("1.0.0"),
        of(later.into_bytes()).published(&held, "community"),
    ];

    let index = index(&published, &held, "community", None).unwrap();

    let directory = read(&index, &published, &held).unwrap();
    let entry = &directory.entries[0];
    let offered = |version| {
        let here = Here {
            version,
            system: Some(Platform::Windows),
        };
        match directory.offer(entry, &here) {
            Some(Offer::Release { release, .. }) => release.version.clone(),
            other => panic!("nothing is offered: {other:?}"),
        }
    };
    assert_eq!(offered(Version::new(1, 61, 1)), "1.0.0");
    assert_eq!(offered(Version::new(1, 62, 0)), "2.0.0");
}

#[test]
fn a_release_shows_the_permissions_its_manifest_asks_for() {
    let held = held(&MADE.first);
    let asking = case("kanban-board", "1.0.0", NETWORK);
    let approved = asking.approved(Approved::ByModerator);
    let seal = sealed(&asking.bytes, &approved, &held, &signer("community")).unwrap();
    let published = [Published {
        name: "asking.zip".to_owned(),
        zip: asking.bytes,
        seal: Some(seal),
        listed: listed(),
    }];

    let offered = offered(&published, &[], REPOSITORY, &held);

    assert_eq!(
        offered.entries[0].versions[0].permissions,
        [Shown {
            id: "network.fetch".to_owned(),
            required: true
        }]
    );
}

#[test]
fn a_space_in_a_manifest_does_not_stop_the_index() {
    let held = held(&MADE.first);
    let manifest = String::from_utf8(written("kanban-board", "1.0.0", "MIT", ""))
        .unwrap()
        .replace(r#"">=1.60.0""#, r#"" >= 1.60.0""#)
        .into_bytes();
    let bytes = zipped(&files(&manifest)).unwrap();
    let spaced = Case {
        sha256: sha256(&bytes),
        manifest,
        bytes,
    };
    let published = [spaced.published(&held, "community")];

    let index = index(&published, &held, "community", None).unwrap();

    let directory = read(&index, &published, &held).unwrap();
    assert_eq!(directory.entries[0].versions[0].tisty, ">=1.60.0");
}

#[test]
fn an_index_naming_a_version_with_no_package_here_is_refused() {
    let held = held(&MADE.first);
    let published = [one("1.0.0"), one("1.1.0")];
    let index = index(&published, &held, "community", None).unwrap();

    let why = read(&index, &published[1..], &held).unwrap_err();

    assert!(why.contains("kanban-board 1.0.0"), "{why}");
}

#[test]
fn a_key_the_list_does_not_name_seals_nothing_and_signs_no_index() {
    let held = held(&MADE.first);
    let kanban = case("kanban-board", "1.0.0", "");

    assert!(kanban.sealed(&held, "next").is_err());
    let published = [one("1.0.0")];
    let mut entries = offered(&published, &[], REPOSITORY, &held);
    assert!(
        indexed(
            &mut entries,
            &[],
            None,
            &published,
            REPOSITORY,
            &held,
            &signer("next")
        )
        .is_err()
    );
}

#[test]
fn a_package_or_a_manifest_other_than_the_ones_checked_is_not_sealed() {
    let held = held(&MADE.first);
    let (kanban, other) = (
        case("kanban-board", "1.0.0", ""),
        case("kanban-board", "1.0.1", ""),
    );
    let seal = |bytes: &[u8], checked: &Checked<'_>| {
        sealed(bytes, checked, &held, &signer("community")).unwrap_err()
    };

    assert!(seal(&other.bytes, &kanban.checked()).contains("the one checked was"));
    let merged = Checked {
        manifest: &other.manifest,
        ..kanban.checked()
    };
    assert!(seal(&kanban.bytes, &merged).contains("not the one merged"));
}

#[test]
fn a_risky_or_critical_permission_waits_for_a_moderator_and_then_is_reviewed() {
    let held = held(&MADE.first);
    for permission in [NETWORK, PROCESSES] {
        let asking = case("kanban-board", "1.0.0", permission);
        let why = asking.sealed(&held, "community").unwrap_err();
        assert!(why.contains("nobody approved it"), "{why}");

        let approved = asking.approved(Approved::ByModerator);
        let seal = sealed(&asking.bytes, &approved, &held, &signer("community")).unwrap();

        let admission = admitted(&asking.bytes, &seal, held.trust()).unwrap();
        assert_eq!(admission.provenance(), Provenance::Reviewed);
    }
}

#[test]
fn an_approval_given_before_seals_what_is_risky_as_listed() {
    let held = held(&MADE.first);
    let asking = case("kanban-board", "1.1.0", NETWORK);

    let before = asking.approved(Approved::Before);
    let seal = sealed(&asking.bytes, &before, &held, &signer("community")).unwrap();

    let admission = admitted(&asking.bytes, &seal, held.trust()).unwrap();
    assert_eq!(admission.provenance(), Provenance::Listed);
}

#[test]
fn an_approval_given_before_never_seals_what_is_critical() {
    let held = held(&MADE.first);
    let asking = case("kanban-board", "1.1.0", PROCESSES);

    let before = asking.approved(Approved::Before);
    let why = sealed(&asking.bytes, &before, &held, &signer("community")).unwrap_err();

    assert!(
        why.contains("critical permission, and nobody approved it"),
        "{why}"
    );
}

#[test]
fn an_approval_given_before_seals_no_id_of_tistys_own() {
    let held = held(&MADE.first);
    for id in own_ids() {
        let own = case(id, "9.0.0", "");

        let before = own.approved(Approved::Before);
        let why = sealed(&own.bytes, &before, &held, &signer("community")).unwrap_err();

        assert!(why.contains("its owner did not approve it"), "{id}: {why}");
    }
}

fn own_ids() -> impl Iterator<Item = &'static str> {
    RESERVED_IDS.iter().copied().chain(["tisty-board"])
}

#[test]
fn an_id_of_tistys_own_is_sealed_only_with_its_owners_approval() {
    let held = held(&MADE.own);
    for id in own_ids() {
        let own = case(id, "9.0.0", "");
        for checked in [own.checked(), own.approved(Approved::ByModerator)] {
            let why = sealed(&own.bytes, &checked, &held, &signer("community")).unwrap_err();
            assert!(why.contains("its owner did not approve it"), "{id}: {why}");
        }

        let approved = own.approved(Approved::ByOwner);
        let seal = sealed(&own.bytes, &approved, &held, &signer("officials")).unwrap();

        let admission = admitted(&own.bytes, &seal, held.trust()).unwrap();
        assert_eq!(admission.provenance(), Provenance::ReviewedToChangeTisty);
    }
}

#[test]
fn the_owners_approval_seals_no_plugin_of_another() {
    let held = held(&MADE.first);
    let kanban = case("kanban-board", "1.0.0", "");

    let approved = kanban.approved(Approved::ByOwner);
    let why = sealed(&kanban.bytes, &approved, &held, &signer("community")).unwrap_err();

    assert!(why.contains("is not an id of Tisty's own"), "{why}");
}

#[test]
fn neither_key_seals_what_is_of_the_other() {
    let (without, with) = (held(&MADE.first), held(&MADE.own));
    let own = case("brainsty", "1.0.0", PROCESSES);
    let approved = own.approved(Approved::ByOwner);

    let none = sealed(&own.bytes, &approved, &without, &signer("community")).unwrap_err();
    assert!(none.contains("names none to seal brainsty"), "{none}");
    assert!(sealed(&own.bytes, &approved, &with, &signer("community")).is_err());
    let seal = sealed(&own.bytes, &approved, &with, &signer("officials")).unwrap();
    assert!(admitted(&own.bytes, &seal, with.trust()).is_ok());
    assert!(
        case("kanban-board", "1.0.0", "")
            .sealed(&with, "officials")
            .is_err()
    );
}

#[test]
fn tistys_own_are_offered_beside_the_others() {
    let held = held(&MADE.own);
    let own = case("brainsty", "1.0.0", "");
    let approved = own.approved(Approved::ByOwner);
    let seal = sealed(&own.bytes, &approved, &held, &signer("officials")).unwrap();
    let published = [
        one("1.0.0"),
        Published {
            name: "own.zip".to_owned(),
            zip: own.bytes,
            seal: Some(seal),
            listed: listed(),
        },
    ];

    let offered = offered(&published, &[], REPOSITORY, &held);
    assert!(offered.left_out.is_empty());
    let entries: Vec<_> = offered.entries.iter().map(|one| one.id.as_str()).collect();
    assert_eq!(entries, ["brainsty", "kanban-board"]);
    let index = index(&published, &held, "community", None).unwrap();

    let ids: Vec<_> = read(&index, &published, &held)
        .unwrap()
        .entries
        .into_iter()
        .map(|one| one.id)
        .collect();
    assert_eq!(ids, ["brainsty", "kanban-board"]);
    assert_eq!(
        crate::index(&published, &held, "community", Some(&index)),
        None
    );
}

#[test]
fn an_id_of_tistys_own_that_this_tisty_does_not_show_stops_no_other() {
    let held = held(&MADE.own);
    let own = case("tisty-board", "1.0.0", "");
    let approved = own.approved(Approved::ByOwner);
    let seal = sealed(&own.bytes, &approved, &held, &signer("officials")).unwrap();
    let published = [
        one("1.0.0"),
        Published {
            name: "own.zip".to_owned(),
            zip: own.bytes,
            seal: Some(seal),
            listed: listed(),
        },
    ];

    let index = index(&published, &held, "community", None).unwrap();

    let read = read(&index, &published, &held).unwrap();
    let ids: Vec<_> = read.entries.iter().map(|one| one.id.as_str()).collect();
    assert_eq!(ids, ["kanban-board"]);
}

#[test]
fn with_no_key_of_the_officials_none_of_tistys_own_is_offered() {
    let held = held(&MADE.first);
    let own = case("brainsty", "1.0.0", "");
    let approved = own.approved(Approved::ByOwner);
    let with = crate::held(&MADE.own);
    let seal = sealed(&own.bytes, &approved, &with, &signer("officials")).unwrap();
    let published = [Published {
        name: "own.zip".to_owned(),
        zip: own.bytes,
        seal: Some(seal),
        listed: listed(),
    }];

    let offered = offered(&published, &[], REPOSITORY, &held);

    assert!(offered.entries.is_empty());
    assert_eq!(
        offered.left_out,
        ["brainsty 1.0.0: the list of keys names none of the officials"]
    );
}

#[test]
fn the_key_of_the_officials_is_put_changed_and_taken_back() {
    let into = copied(&MADE.first);
    let said = |officials: Option<&str>, revoke: &[&str]| {
        let revoke: Vec<String> = revoke.iter().map(|one| (*one).to_owned()).collect();
        let change = Change {
            community: None,
            officials,
            revoke: &revoke,
            ..nothing()
        };
        next(MADE.secrets.path(), into.path(), &change)
    };
    let none = said(None, &["officials"]).unwrap_err();
    assert!(none.contains("no key of the officials"), "{none}");

    let put = said(Some("officials"), &[]).unwrap();
    let first = put.officials.clone().unwrap();
    assert_eq!(held(&into).of("brainsty").unwrap(), &first);
    assert_ne!(put.community, put.officials);
    let again = said(Some("officials"), &[]).unwrap_err();
    assert!(again.contains("make another"), "{again}");
    assert!(said(Some("community"), &[]).is_err());

    let changed = said(Some("other"), &[]).unwrap();
    assert_ne!(changed.officials, Some(first));
    assert_eq!((changed.until, changed.revoked.len()), (put.until, 0));

    let taken = said(None, &["officials"]).unwrap();
    assert_eq!(taken.revoked, [changed.officials.unwrap()]);
    assert_eq!(taken.officials, None);
    assert_eq!(taken.community, put.community);
    assert!(held(&into).of("brainsty").is_err());
    assert_eq!(held(&into).of("kanban").unwrap(), &put.community.unwrap());
}

#[test]
fn a_later_day_asks_for_a_new_key_of_the_officials_too() {
    let into = copied(&MADE.own);
    let said = |community, officials, day: &str| {
        let change = Change {
            community: Some((community, day.parse().unwrap())),
            officials,
            ..nothing()
        };
        next(MADE.secrets.path(), into.path(), &change)
    };

    let why = said("next", None, "2028-01-01").unwrap_err();
    assert!(why.contains("key of the officials"), "{why}");
    let same = said("next", None, "2027-12-31").unwrap();
    assert_eq!(same.officials, held(&MADE.own).keys.officials);
    let later = said("community", Some("other"), "2028-01-01").unwrap();
    assert!(later.until > same.until);
}

struct Command {
    keys: TempDir,
    signer: &'static str,
    folder: TempDir,
    sha256: String,
}

impl Command {
    fn over(case: &Case) -> Self {
        let into = copied(&MADE.first);
        let now = jiff::Timestamp::now();
        let month = jiff::Timestamp::from_second(now.as_second() + 30 * 24 * 60 * 60).unwrap();
        let day = jiff::tz::TimeZone::UTC.to_datetime(month).date();
        let change = Change {
            community: Some(("next", day)),
            officials: Some("officials"),
            now: u64::try_from(now.as_second()).unwrap(),
            ..nothing()
        };
        next(MADE.secrets.path(), into.path(), &change).unwrap();
        let folder = tempfile::tempdir().unwrap();
        std::fs::write(folder.path().join("package.zip"), &case.bytes).unwrap();
        std::fs::write(folder.path().join("manifest.json"), &case.manifest).unwrap();
        Self {
            keys: into,
            signer: "next",
            folder,
            sha256: case.sha256.clone(),
        }
    }

    fn sealed(&self) -> std::path::PathBuf {
        self.folder.path().join("seal.json")
    }

    fn seal(&self, flags: &[&str]) -> std::process::Output {
        let at = |name: &str| self.folder.path().join(name);
        std::process::Command::new(env!("CARGO_BIN_EXE_tisty-directory"))
            .arg("seal")
            .args([at("package.zip"), self.sealed()])
            .arg("--keys")
            .arg(self.keys.path())
            .args(["--sha256", &self.sha256])
            .arg("--manifest")
            .arg(at("manifest.json"))
            .args(flags)
            .env(
                "TISTY_SIGNING_KEY",
                std::fs::read_to_string(
                    MADE.secrets.path().join(format!("{}.secret", self.signer)),
                )
                .unwrap(),
            )
            .env("TISTY_SIGNING_PASSWORD", "")
            .output()
            .unwrap()
    }
}

#[test]
fn the_command_takes_the_owners_approval_for_tistys_own_and_no_two_at_once() {
    let command = Command {
        signer: "officials",
        ..Command::over(&case("brainsty", "1.0.0", ""))
    };

    for flags in [
        &[][..],
        &["--approved"],
        &["--approved-before"],
        &["--approved", "--official"],
    ] {
        assert!(!command.seal(flags).status.success(), "{flags:?}");
        assert!(!command.sealed().exists(), "{flags:?}");
    }
    assert!(command.seal(&["--official"]).status.success());
}

#[test]
fn the_command_refuses_any_two_approvals_at_once() {
    let command = Command::over(&case("kanban-board", "1.1.0", NETWORK));

    for flags in [
        &["--approved", "--approved-before"][..],
        &["--approved-before", "--official"],
        &["--approved", "--official"],
        &["--approved", "--approved-before", "--official"],
    ] {
        let said = command.seal(flags);
        let why = String::from_utf8_lossy(&said.stderr);
        assert!(!said.status.success(), "{flags:?}");
        assert!(
            why.contains("tisty-directory seal <package.zip>"),
            "{flags:?}: {why}"
        );
        assert!(!command.sealed().exists(), "{flags:?}");
    }
    for flag in ["--approved-before", "--approved"] {
        let said = command.seal(&[flag]);
        assert!(
            said.status.success(),
            "{flag}: {}",
            String::from_utf8_lossy(&said.stderr)
        );
        std::fs::remove_file(command.sealed()).unwrap();
    }
}

#[test]
fn past_its_day_the_key_seals_nothing_and_says_so_two_months_before() {
    let mut held = held(&MADE.first);
    let until = held.keys.until;
    held.now = until - 61 * 24 * 60 * 60;
    assert_eq!(held.runs_out(), None);
    held.now = until - 59 * 24 * 60 * 60;
    assert!(held.runs_out().unwrap().contains("59 days"));

    held.now = until + 1;

    let why = case("kanban-board", "1.0.0", "").sealed(&held, "community");
    assert!(why.unwrap_err().contains("Expired"));
}

fn versions(published: &[Published], withdrawn: &str, held: &Held) -> Vec<String> {
    let withdrawn = withdrawals(withdrawn.as_bytes()).unwrap();
    offered(published, &withdrawn, REPOSITORY, held)
        .entries
        .into_iter()
        .flat_map(|one| one.versions)
        .map(|one| one.version)
        .collect()
}

#[test]
fn the_index_offers_finished_versions_before_trial_ones_newest_first() {
    let held = held(&MADE.first);
    let published = ["1.9.0", "2.0.0-beta.1", "1.10.0", "2.0.0-rc.1", "1.2.0"].map(one);

    assert_eq!(
        versions(&published, "[]", &held),
        ["1.10.0", "1.9.0", "1.2.0", "2.0.0-rc.1", "2.0.0-beta.1"]
    );
}

#[test]
fn the_index_offers_ten_versions_and_a_trial_one_takes_no_finished_place() {
    let held = held(&MADE.first);
    let mut published: Vec<Published> = (0..11).map(|at| one(&format!("1.{at}.0"))).collect();
    published.push(one("2.0.0-beta.1"));
    let newest_ten: Vec<String> = (1..11).rev().map(|at| format!("1.{at}.0")).collect();

    assert_eq!(versions(&published, "[]", &held), newest_ten);

    published[10].seal = None;
    let next_ten: Vec<String> = (0..10).rev().map(|at| format!("1.{at}.0")).collect();
    assert_eq!(versions(&published, "[]", &held), next_ten);
}

#[test]
fn a_withdrawn_version_is_not_offered() {
    let held = held(&MADE.first);
    let published = ["1.9.0", "1.10.0", "1.2.0"].map(one);
    let withdrawn = |versions: &str| {
        format!(
            r#"[{{"id":"kanban-board","versions":{versions},"reason":"security","why":"It sent notes away.","on":"2026-12-21"}}]"#
        )
    };

    assert_eq!(
        versions(&published, &withdrawn(r#"["1.10.0"]"#), &held),
        ["1.9.0", "1.2.0"]
    );
    let none = withdrawals(withdrawn(r#"["*"]"#).as_bytes()).unwrap();
    let offered = offered(&published, &none, REPOSITORY, &held);
    assert!(offered.entries.is_empty());
}

#[test]
fn what_was_withdrawn_goes_in_the_signed_index() {
    let held = held(&MADE.first);
    let withdrawn = withdrawals(
        br#"[{"id":"other-one","versions":["*"],"reason":"security","why":"It sent notes away.","on":"2026-12-21"}]"#,
    )
    .unwrap();
    let published = [one("1.0.0")];
    let mut entries = offered(&published, &withdrawn, REPOSITORY, &held);

    let index = indexed(
        &mut entries,
        &withdrawn,
        None,
        &published,
        REPOSITORY,
        &held,
        &signer("community"),
    );

    let directory = read(&index.unwrap().unwrap().directory, &published, &held).unwrap();
    assert_eq!(directory.withdrawn, withdrawn);
    assert!(directory.pauses("other-one", "3.0.0").is_some());
}

#[test]
fn a_version_whose_seal_does_not_hold_is_left_out_alone() {
    let held = held(&MADE.first);
    let mut unsealed = one("1.1.0");
    unsealed.seal = None;
    let mut swapped = case("swapped-one", "1.0.0", "").published(&held, "community");
    swapped.seal = one("1.0.0").seal;
    let good = case("other-one", "1.0.0", "").published(&held, "community");
    let published = [one("1.0.0"), unsealed, swapped, good];

    let offered = offered(&published, &[], REPOSITORY, &held);

    let kept: Vec<_> = offered
        .entries
        .iter()
        .flat_map(|one| {
            one.versions
                .iter()
                .map(|release| (one.id.as_str(), release.version.as_str()))
        })
        .collect();
    assert_eq!(kept, [("kanban-board", "1.0.0"), ("other-one", "1.0.0")]);
    assert_eq!(offered.left_out.len(), 2);
    assert!(offered.left_out[0].contains("kanban-board 1.1.0: its release carries no seal"));
    assert!(offered.left_out[1].contains("swapped-one 1.0.0"));
}

#[test]
fn an_index_that_would_say_the_same_is_not_signed_again_and_a_new_one_is_always_later() {
    let mut held = held(&MADE.first);
    let mut published = vec![one("1.0.0")];
    let first = index(&published, &held, "community", None).unwrap();

    assert!(index(&published, &held, "community", Some(&first)).is_none());

    published.push(one("1.1.0"));
    held.now = NOW - 10;
    let second = index(&published, &held, "community", Some(&first)).unwrap();
    assert_eq!(read(&second, &published, &held).unwrap().issued, NOW + 1);
}

#[test]
fn after_a_leak_the_index_goes_out_at_once_and_each_plugin_comes_back_once_sealed_again() {
    let (before, mut after) = (held(&MADE.first), held(&MADE.leaked));
    let mut published = vec![one("1.0.0"), one("1.1.0")];
    let stolen = index(&published, &before, "community", None).unwrap();

    let offered = offered(&published, &[], REPOSITORY, &after);
    assert!(offered.entries.is_empty());
    let empty = index(&published, &after, "next", Some(&stolen)).unwrap();
    assert!(read(&stolen, &published, &after).is_err());

    after.now += 1;
    published[1] = case("kanban-board", "1.1.0", "").published(&after, "next");
    let whole = index(&published, &after, "next", Some(&empty)).unwrap();
    let entry = &read(&whole, &published, &after).unwrap().entries[0];
    let again: Vec<_> = entry.versions.iter().map(|one| &one.version).collect();
    assert_eq!(again, ["1.1.0"]);
}

#[test]
fn a_new_list_goes_into_the_index_even_when_nothing_else_changed() {
    let (before, after) = (held(&MADE.first), held(&MADE.rotated));
    let first = index(&[], &before, "community", None).unwrap();

    let again = index(&[], &after, "next", Some(&first)).unwrap();

    let index: Index = serde_json::from_slice(&again).unwrap();
    assert_eq!(index.keys, after.list);
}

#[test]
fn a_list_follows_the_one_before_and_only_a_root_signs_it() {
    let (first, leaked) = (held(&MADE.first), held(&MADE.leaked));

    assert_eq!((first.keys.serial, leaked.keys.serial), (1, 2));
    assert_eq!(leaked.keys.revoked, [first.keys.community.clone().unwrap()]);
    let change = Change {
        by: "community",
        ..nothing()
    };
    assert!(next(MADE.secrets.path(), MADE.first.path(), &change).is_err());
}

fn nothing() -> Change<'static> {
    Change {
        community: Some(("next", "2027-12-31".parse().unwrap())),
        officials: None,
        revoke: &[],
        by: "main",
        now: NOW,
    }
}

fn copied(from: &TempDir) -> TempDir {
    let into = tempfile::tempdir().unwrap();
    for name in ["roots.json", "list.json"] {
        std::fs::copy(from.path().join(name), into.path().join(name)).unwrap();
    }
    into
}

#[test]
fn a_key_lasts_a_year_at_most_and_going_on_is_changing_it() {
    let into = copied(&MADE.first);
    let said = |name, day: &str| {
        let change = Change {
            community: Some((name, day.parse().unwrap())),
            ..nothing()
        };
        next(MADE.secrets.path(), into.path(), &change)
    };

    assert!(
        said("community", "2027-12-31")
            .unwrap_err()
            .contains("make another")
    );
    for day in ["2028-01-17", "2027-01-01"] {
        assert!(
            said("next", day).unwrap_err().contains("a year away"),
            "{day}"
        );
    }
    assert_eq!(said("next", "2028-01-15").unwrap().serial, 2);
    let idle = Change {
        community: None,
        ..nothing()
    };
    assert!(next(MADE.secrets.path(), into.path(), &idle).is_err());
}

#[test]
fn the_key_in_force_is_taken_back_with_nothing_but_a_root_at_hand() {
    let (into, only_root) = (copied(&MADE.rotated), tempfile::tempdir().unwrap());
    let root = "main.secret";
    std::fs::copy(MADE.secrets.path().join(root), only_root.path().join(root)).unwrap();
    let before = held(&into).keys;
    let revoke = ["community".to_owned()];
    let change = Change {
        community: None,
        revoke: &revoke,
        ..nothing()
    };

    let keys = next(only_root.path(), into.path(), &change).unwrap();

    assert_eq!(keys.revoked, [before.community.unwrap()]);
    assert_eq!((keys.community, keys.until), (None, before.until));
    assert!(held(&into).community().is_err());
    assert!(next(only_root.path(), into.path(), &change).is_err());
}

#[test]
fn an_ed25519_key_is_never_taken_for_one() {
    let folder = tempfile::tempdir().unwrap();
    let minisign = std::env::var("MINISIGN").unwrap_or("minisign".to_owned());
    let done = std::process::Command::new(minisign)
        .current_dir(folder.path())
        .args(["-G", "-E", "-W", "-p", "old.pub", "-s", "old.secret"])
        .output()
        .unwrap();
    assert!(done.status.success());
    let change = Change {
        community: Some(("old", "2027-12-31".parse().unwrap())),
        ..nothing()
    };

    let said = next(folder.path(), copied(&MADE.first).path(), &change);

    assert!(said.unwrap_err().contains("no SLH-DSA key"));
}

#[test]
fn a_key_is_never_left_inside_a_repository_nor_over_another() {
    let folder = tempfile::tempdir().unwrap();
    std::fs::create_dir(folder.path().join(".git")).unwrap();

    assert!(made(&folder.path().join("keys"), "main", true).is_err());
    let again = made(MADE.secrets.path(), "main", true).unwrap_err();
    assert!(again.contains("there already"), "{again}");
}

fn junk() -> Published {
    Published {
        name: "broken-9.0.0.zip".to_owned(),
        zip: b"not a package".to_vec(),
        seal: None,
        listed: listed(),
    }
}

fn withdrawn_elsewhere() -> Vec<Withdrawn> {
    withdrawals(
        br#"[{"id":"other-one","versions":["*"],"reason":"security","why":"It sent notes away.","on":"2026-12-21"}]"#,
    )
    .unwrap()
}

#[test]
fn a_package_that_cannot_be_read_is_left_out_and_the_rest_go_out() {
    let held = held(&MADE.first);
    let published = [junk(), one("1.0.0")];
    let withdrawn = withdrawn_elsewhere();

    let mut offered = offered(&published, &withdrawn, REPOSITORY, &held);
    let index = indexed(
        &mut offered,
        &withdrawn,
        None,
        &published,
        REPOSITORY,
        &held,
        &signer("community"),
    );

    let directory = read(&index.unwrap().unwrap().directory, &published, &held).unwrap();
    assert_eq!(directory.entries.len(), 1);
    assert_eq!(directory.withdrawn, withdrawn);
    assert_eq!(offered.left_out.len(), 1);
    assert!(offered.left_out[0].starts_with("broken-9.0.0.zip: "));
}

#[test]
fn an_entry_the_app_would_not_show_is_left_out_and_the_rest_go_out() {
    let held = held(&MADE.first);
    let published = [one("1.0.0")];
    let withdrawn = withdrawn_elsewhere();
    for name in ["", "Tisty Diagrams"] {
        let mut offered = offered(&published, &withdrawn, REPOSITORY, &held);
        let mut unshown = offered.entries[0].clone();
        unshown.id = "not-shown".to_owned();
        unshown.name = name.to_owned();
        offered.entries.push(unshown);

        let index = indexed(
            &mut offered,
            &withdrawn,
            None,
            &published,
            REPOSITORY,
            &held,
            &signer("community"),
        );

        let directory = read(&index.unwrap().unwrap().directory, &published, &held).unwrap();
        let ids: Vec<_> = directory
            .entries
            .iter()
            .map(|one| one.id.as_str())
            .collect();
        assert_eq!(ids, ["kanban-board"], "{name:?}");
        assert_eq!(directory.withdrawn, withdrawn);
        assert_eq!(offered.left_out, ["not-shown: the app would not show it"]);
    }
}

#[test]
fn the_command_warns_of_a_package_it_cannot_read_and_signs_the_rest() {
    let into = copied(&MADE.first);
    let now = jiff::Timestamp::now();
    let month = jiff::Timestamp::from_second(now.as_second() + 30 * 24 * 60 * 60).unwrap();
    let change = Change {
        community: Some(("next", jiff::tz::TimeZone::UTC.to_datetime(month).date())),
        now: u64::try_from(now.as_second()).unwrap(),
        ..nothing()
    };
    next(MADE.secrets.path(), into.path(), &change).unwrap();
    let held = Held::at(into.path(), change.now).unwrap();
    let good = case("kanban-board", "1.0.0", "").published(&held, "next");
    let folder = tempfile::tempdir().unwrap();
    let packages = folder.path().join("packages");
    std::fs::create_dir(&packages).unwrap();
    std::fs::write(packages.join("kanban-board-1.0.0.zip"), &good.zip).unwrap();
    std::fs::write(
        packages.join("kanban-board-1.0.0.zip.seal.json"),
        good.seal.unwrap(),
    )
    .unwrap();
    std::fs::write(
        packages.join("kanban-board-1.0.0.zip.listed.json"),
        r#"{"author":"ana","on":"2026-12-24"}"#,
    )
    .unwrap();
    std::fs::write(packages.join("broken-9.0.0.zip"), junk().zip).unwrap();
    let torn = case("torn", "1.0.0", "").published(&held, "next");
    std::fs::write(packages.join("torn-1.0.0.zip"), &torn.zip).unwrap();
    std::fs::write(
        packages.join("torn-1.0.0.zip.seal.json"),
        torn.seal.unwrap(),
    )
    .unwrap();
    std::fs::write(packages.join("torn-1.0.0.zip.listed.json"), "{").unwrap();
    let withdrawn = folder.path().join("withdrawn.json");
    std::fs::write(&withdrawn, "[]").unwrap();

    let said = std::process::Command::new(env!("CARGO_BIN_EXE_tisty-directory"))
        .arg("index")
        .args([
            &packages,
            &folder.path().join("directory.json"),
            &folder.path().join("abouts.json"),
        ])
        .arg("--keys")
        .arg(into.path())
        .args(["--repository", REPOSITORY, "--withdrawn"])
        .arg(&withdrawn)
        .env(
            "TISTY_SIGNING_KEY",
            std::fs::read_to_string(MADE.secrets.path().join("next.secret")).unwrap(),
        )
        .env("TISTY_SIGNING_PASSWORD", "")
        .output()
        .unwrap();

    let (out, err) = (
        String::from_utf8_lossy(&said.stdout),
        String::from_utf8_lossy(&said.stderr),
    );
    assert!(said.status.success(), "{err}");
    assert!(out.contains("signed, with 1 plugins"), "{out}");
    assert!(
        err.contains("::warning::left out of the index: broken-9.0.0.zip"),
        "{err}"
    );
}

const TOLD: &str = r#"{"id":"kanban-board","name":"Kanban board","version":"1.0.0","api":"1.0.0",
        "description":"A board.","about":"A board of your tasks.\nIt moves them.",
        "categories":["planning"],"keywords":["kanban","cards"],
        "author":{"name":"Somebody","url":"https://example.com"},"repository":"https://github.com/ana/kanban",
        "license":"MIT","tisty":">=1.60.0","platforms":["windows","macos"],
        "permissions":[],"contributes":{}}"#;

fn telling(manifest: &str, locales: &[(&str, &str)]) -> Published {
    let mut files = files(manifest.as_bytes());
    for (tongue, said) in locales {
        files.insert(format!("locales/{tongue}.json"), said.as_bytes().to_vec());
    }
    let bytes = zipped(&files).unwrap();
    let case = Case {
        sha256: sha256(&bytes),
        manifest: manifest.as_bytes().to_vec(),
        bytes,
    };
    case.published(&held(&MADE.first), "community")
}

fn signed_over(published: &[Published], previous: Option<&[u8]>) -> Option<Signed> {
    let held = held(&MADE.first);
    let mut offered = offered(published, &[], REPOSITORY, &held);
    indexed(
        &mut offered,
        &[],
        previous,
        published,
        REPOSITORY,
        &held,
        &signer("community"),
    )
    .unwrap()
}

#[test]
fn an_entry_tells_whose_it_is_and_how_it_is_found_in_each_language() {
    let es = r#"{"name":"Tablero","keywords":["tablero"],"about":"Un tablero de tus tareas."}"#;
    let published = [telling(TOLD, &[("es", es), ("fr", "{}")])];
    let signed = signed_over(&published, None).unwrap();
    let directory = read(&signed.directory, &published, &held(&MADE.first)).unwrap();

    let entry = &directory.entries[0];
    assert_eq!(
        (entry.author.as_str(), entry.versions[0].on.as_str()),
        ("ana", "2026-12-24")
    );
    assert_eq!(
        (&entry.categories[..], &entry.keywords[..]),
        (
            &["planning".to_owned()][..],
            &["kanban".to_owned(), "cards".to_owned()][..]
        )
    );
    assert_eq!(entry.locales.keys().collect::<Vec<_>>(), ["es"]);
    assert_eq!(
        (entry.told("es").name, entry.told("en").name),
        ("Tablero", "Kanban board")
    );

    let named = directory.abouts.unwrap();
    assert_eq!(
        named.url,
        format!(
            "https://github.com/{REPOSITORY}/releases/download/directory-{}/abouts.json",
            directory.issued
        )
    );
    let abouts = Abouts::read(&signed.abouts.unwrap(), &named).unwrap();
    assert_eq!(
        abouts.of("kanban-board", "es"),
        Some("Un tablero de tus tareas.")
    );
    assert_eq!(
        abouts.of("kanban-board", "fr"),
        Some("A board of your tasks.\nIt moves them.")
    );
}

#[test]
fn the_same_plugins_ask_for_no_new_index_and_a_new_long_text_does() {
    let published = [telling(TOLD, &[])];
    let first = signed_over(&published, None).unwrap();
    assert!(signed_over(&published, Some(&first.directory)).is_none());

    let es = r#"{"about":"Un tablero."}"#;
    assert!(signed_over(&[telling(TOLD, &[("es", es)])], Some(&first.directory)).is_some());

    let quiet = [one("1.0.0")];
    let none = signed_over(&quiet, None).unwrap();
    assert!(none.abouts.is_none());
    assert!(signed_over(&quiet, Some(&none.directory)).is_none());
}

#[test]
fn what_says_no_author_or_day_is_left_out_alone() {
    let held = held(&MADE.first);
    let mut unsaid = one("1.1.0");
    unsaid.listed = None;
    let published = [unsaid, one("1.0.0")];
    let offered = offered(&published, &[], REPOSITORY, &held);
    assert_eq!(offered.entries[0].versions.len(), 1);
    assert_eq!(
        offered.left_out,
        ["kanban-board 1.1.0: nothing says whose it is and when it was signed"]
    );

    for (author, on) in [("", "2026-12-24"), ("ana", "yesterday")] {
        let mut wrong = telling(TOLD, &[]);
        wrong.listed = Some(Listed {
            author: author.to_owned(),
            on: on.to_owned(),
        });
        let signed = signed_over(&[wrong], None).unwrap();
        assert!(signed.abouts.is_none(), "{author} {on}");
    }
}

#[test]
fn an_index_too_large_gives_up_versions_before_it_gives_up() {
    let held = held(&MADE.first);
    let published = [one("1.1.0"), one("1.0.0")];
    let mut offered = offered(&published, &[], REPOSITORY, &held);
    let entry = offered.entries[0].clone();
    offered.entries = (0..2_200)
        .map(|at| {
            let mut one = entry.clone();
            one.id = format!("board-{at}");
            for release in &mut one.versions {
                release.zip = "a".repeat(1_900);
            }
            one
        })
        .collect();

    let said = indexed(
        &mut offered,
        &[],
        None,
        &published,
        REPOSITORY,
        &held,
        &signer("community"),
    );

    let why = said.err().unwrap();
    assert!(why.contains("with one version of each plugin"), "{why}");
    assert!(offered.entries.iter().all(|one| one.versions.len() == 1));
    assert_eq!(offered.left_out.len(), 1);
}
