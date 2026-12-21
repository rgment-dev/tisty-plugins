use std::collections::BTreeMap;

use semver::Version;
use serde::Deserialize;
use tisty_plugin::archive::{LIMITS, contents};
use tisty_plugin::directory::{Directory, Entry, Sealed, Shown, delivered, opened, seal};
use tisty_plugin::package::{MANIFEST, sha256};
use tisty_plugin::trust::Roots;

use crate::key::Signer;
use crate::package::admitted;

const EVERY: &str = "*";

/// One line of withdrawn.json: what stopped being offered, and why, in words anyone can read.
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Withdrawal {
    pub id: String,
    /// The versions it reaches, or `*` for all of them, those to come included.
    pub versions: Vec<String>,
    pub reason: Reason,
    pub why: String,
    pub on: jiff::civil::Date,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Reason {
    Security,
    Terms,
    Reports,
    Author,
}

pub fn withdrawals(bytes: &[u8]) -> Result<Vec<Withdrawal>, String> {
    let said: Vec<Withdrawal> =
        serde_json::from_slice(bytes).map_err(|e| format!("withdrawn.json: {e}"))?;
    for one in &said {
        let versions = one
            .versions
            .iter()
            .all(|version| version == EVERY || Version::parse(version).is_ok());
        if one.versions.is_empty() || !versions || one.why.trim().is_empty() {
            return Err(format!(
                "withdrawn.json: {} needs its versions, each exact or `*`, and a why",
                one.id
            ));
        }
    }
    Ok(said)
}

fn is_withdrawn(id: &str, version: &str, withdrawn: &[Withdrawal]) -> bool {
    withdrawn.iter().any(|one| {
        one.id == id
            && one
                .versions
                .iter()
                .any(|said| said == EVERY || said == version)
    })
}

/// How a release and its file are called, which is where the index says the package is.
pub fn address(repository: &str, id: &str, version: &str) -> String {
    format!("https://github.com/{repository}/releases/download/{id}-v{version}/{id}-{version}.zip")
}

/// The newest version of each plugin that is still offered. One of those this root did not seal stops the whole index.
pub fn entries(
    packages: &[Vec<u8>],
    withdrawn: &[Withdrawal],
    repository: &str,
    roots: Roots<'_>,
) -> Result<Vec<Entry>, String> {
    let mut newest: BTreeMap<String, (Version, &[u8])> = BTreeMap::new();
    for bytes in packages {
        let said = named(bytes)?;
        if is_withdrawn(&said.id, &said.version.to_string(), withdrawn) {
            continue;
        }
        if newest
            .get(&said.id)
            .is_none_or(|(newer, _)| *newer < said.version)
        {
            newest.insert(said.id, (said.version, bytes));
        }
    }
    // Only what is offered is judged, so an old package newer rules refuse never stops a withdrawal.
    newest
        .into_values()
        .map(|(_, bytes)| entry(bytes, repository, roots))
        .collect()
}

/// What a package calls itself, read before anything vouches for it.
#[derive(Deserialize)]
struct Named {
    id: String,
    version: Version,
}

fn named(bytes: &[u8]) -> Result<Named, String> {
    let files = contents(bytes, LIMITS).map_err(|e| e.to_string())?;
    let manifest = files.get(MANIFEST).ok_or("a package has no manifest")?;
    serde_json::from_slice(manifest).map_err(|e| e.to_string())
}

fn entry(bytes: &[u8], repository: &str, roots: Roots<'_>) -> Result<Entry, String> {
    let admission = admitted(bytes, roots)?;
    let said = admission.manifest();
    let version = said.version.to_string();
    Ok(Entry {
        id: said.id.clone(),
        name: said.name.clone(),
        zip: address(repository, &said.id, &version),
        version,
        description: Some(said.description.clone()),
        tags: Vec::new(),
        permissions: shown(&said.permissions),
        sha256: sha256(bytes),
        size: bytes.len() as u64,
    })
}

// One permission may be asked for several times with another reach, and the index names it once each way.
fn shown(asked: &[tisty_plugin::manifest::Permission]) -> Vec<Shown> {
    let mut shown: Vec<Shown> = Vec::new();
    for one in asked {
        let said = Shown {
            id: one.rule.id.to_owned(),
            required: one.required,
        };
        if !shown.contains(&said) {
            shown.push(said);
        }
    }
    shown
}

/// The index, signed and read back as the app reads it. None when it would say what the last one said, under the same key.
pub fn signed(
    entries: Vec<Entry>,
    previous: Option<&[u8]>,
    packages: &[Vec<u8>],
    now: u64,
    signer: &Signer,
) -> Result<Option<Vec<u8>>, String> {
    let last = previous
        .map(|bytes| opened(bytes, signer.root(), &[], None))
        .transpose()
        .map_err(|e| format!("the last index does not hold: {e:?}"))?;
    let same_key = previous
        .and_then(|bytes| serde_json::from_slice::<Sealed>(bytes).ok())
        .is_some_and(|one| one.signed.certificate == signer.certificate);
    if same_key && last.as_ref().is_some_and(|one| one.entries == entries) {
        return Ok(None);
    }
    // The app refuses an index older than the last it saw.
    let issued = last.as_ref().map_or(now, |one| now.max(one.issued + 1));
    let directory = Directory { issued, entries };
    let sealed = seal(&signer.key, &signer.certificate, &directory)
        .ok_or("the index could not be signed")?;
    let bytes = serde_json::to_vec(&sealed).map_err(|e| e.to_string())?;
    read(&bytes, signer.root(), packages)?;
    Ok(Some(bytes))
}

/// Read as the app does: the seal, each entry, and the bytes each one promises.
pub fn read(bytes: &[u8], root: &str, packages: &[Vec<u8>]) -> Result<Directory, String> {
    let directory =
        opened(bytes, root, &[], None).map_err(|e| format!("the app would refuse it: {e:?}"))?;
    for entry in &directory.entries {
        if !packages.iter().any(|one| delivered(entry, one)) {
            return Err(format!(
                "no package here is the {} {} the index names",
                entry.id, entry.version
            ));
        }
    }
    Ok(directory)
}
