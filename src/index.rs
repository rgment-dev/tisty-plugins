use std::cmp::Reverse;
use std::collections::BTreeMap;

use semver::Version;
use serde::Deserialize;
use tisty_plugin::archive::{LIMITS, contents};
use tisty_plugin::directory::{
    self, Directory, Entry, Fault, Index, Reason, Release, Shown, Withdrawn, delivered, to_sign,
};
use tisty_plugin::manifest::{Manifest, Permission};
use tisty_plugin::package::{MANIFEST, sha256};
use tisty_plugin::reserved;
use tisty_plugin::sealed::Sealed;

use crate::key::Signer;
use crate::keys::Held;
use crate::package::admitted;

const EVERY: &str = "*";
const MOST_VERSIONS: usize = 10;

pub struct Published {
    pub name: String,
    pub zip: Vec<u8>,
    pub seal: Option<Vec<u8>>,
}

pub fn withdrawals(bytes: &[u8]) -> Result<Vec<Withdrawn>, String> {
    let said: Vec<Withdrawn> =
        serde_json::from_slice(bytes).map_err(|e| format!("withdrawn.json: {e}"))?;
    for one in &said {
        let versions = one
            .versions
            .iter()
            .all(|version| version == EVERY || Version::parse(version).is_ok());
        let on = one.on.parse::<jiff::civil::Date>().is_ok();
        let known = one.reason != Reason::Other;
        if one.versions.is_empty() || !versions || !on || !known || one.why.trim().is_empty() {
            return Err(format!(
                "withdrawn.json: {} needs its versions, each exact or `*`, a reason, a why and a day",
                one.id
            ));
        }
    }
    Ok(said)
}

fn is_withdrawn(id: &str, version: &str, withdrawn: &[Withdrawn]) -> bool {
    withdrawn.iter().any(|one| {
        one.id == id
            && one
                .versions
                .iter()
                .any(|said| said == EVERY || said == version)
    })
}

pub fn address(repository: &str, id: &str, version: &str) -> String {
    format!("https://github.com/{repository}/releases/download/{id}-v{version}/{id}-{version}.zip")
}

#[derive(Debug, Default)]
pub struct Offered {
    pub entries: Vec<Entry>,
    pub left_out: Vec<String>,
}

pub fn offered(
    published: &[Published],
    withdrawn: &[Withdrawn],
    repository: &str,
    held: &Held,
) -> Offered {
    let mut plugins: BTreeMap<String, Vec<(Stated, &Published)>> = BTreeMap::new();
    let mut offered = Offered::default();
    for one in published {
        let said = match stated(&one.zip) {
            Ok(said) => said,
            Err(why) => {
                offered.left_out.push(format!("{}: {why}", one.name));
                continue;
            }
        };
        if !is_withdrawn(&said.id, &said.version.to_string(), withdrawn) {
            plugins
                .entry(said.id.clone())
                .or_default()
                .push((said, one));
        }
    }
    for (id, mut each) in plugins {
        each.sort_by_key(|(said, _)| Reverse((said.version.pre.is_empty(), said.version.clone())));
        let mut entry: Option<Entry> = None;
        for (said, one) in each {
            let kept = entry.as_ref().map_or(0, |it| it.versions.len());
            if kept == MOST_VERSIONS {
                break;
            }
            let version = said.version.clone();
            match released(said, one, repository, held) {
                Ok((manifest, release)) => entry
                    .get_or_insert_with(|| Entry {
                        id: id.clone(),
                        name: manifest.name,
                        description: Some(manifest.description),
                        tags: Vec::new(),
                        versions: Vec::new(),
                    })
                    .versions
                    .push(release),
                Err(why) => offered.left_out.push(format!("{id} {version}: {why}")),
            }
        }
        offered.entries.extend(entry);
    }
    offered
}

#[derive(Deserialize)]
struct Stated {
    id: String,
    version: Version,
    platforms: Vec<String>,
}

fn stated(bytes: &[u8]) -> Result<Stated, String> {
    let files = contents(bytes, LIMITS).map_err(|e| e.to_string())?;
    let manifest = files.get(MANIFEST).ok_or("a package has no manifest")?;
    serde_json::from_slice(manifest).map_err(|e| e.to_string())
}

fn released(
    said: Stated,
    one: &Published,
    repository: &str,
    held: &Held,
) -> Result<(Manifest, Release), String> {
    if reserved(&said.id) && held.keys.officials.is_none() {
        return Err("the list of keys names none of the officials".into());
    }
    let seal = one.seal.as_deref().ok_or("its release carries no seal")?;
    let admission = admitted(&one.zip, seal, held.trust())?;
    let manifest = admission.manifest().clone();
    let version = said.version.to_string();
    let release = Release {
        zip: address(repository, &said.id, &version),
        version,
        api: manifest.api.to_string(),
        tisty: manifest.tisty.to_string(),
        platforms: said.platforms,
        permissions: shown(&manifest.permissions),
        sha256: sha256(&one.zip),
        size: one.zip.len() as u64,
        print: admission.print().to_owned(),
    };
    Ok((manifest, release))
}

fn shown(asked: &[Permission]) -> Vec<Shown> {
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

fn opened(bytes: &[u8], held: &Held) -> Result<Directory, Fault> {
    let here = directory::Held {
        roots: Some(&held.roots),
        keys: Some(&held.keys),
        floor: None,
        clock: held.now,
    };
    directory::read(bytes, &here)
        .directory
        .map(|(directory, _)| directory)
}

fn refused(why: &Fault) -> String {
    format!("the app would refuse it: {why:?}")
}

fn unshown(bytes: &[u8], directory: &Directory, held: &Held) -> Result<Vec<String>, String> {
    let named = |id: &str| directory.entries.iter().any(|one| one.id == id);
    match opened(bytes, held) {
        Ok(shown) => Ok(directory
            .entries
            .iter()
            .filter(|one| !shown.entries.contains(one))
            .map(|one| one.id.clone())
            .collect()),
        Err(Fault::BadEntry(id)) if named(&id) => Ok(vec![id]),
        Err(why) => Err(refused(&why)),
    }
}

fn last(previous: Option<&[u8]>, held: &Held) -> Option<(Directory, Sealed)> {
    let bytes = previous?;
    let keys = serde_json::from_slice::<Index>(bytes).ok()?.keys;
    Some((opened(bytes, held).ok()?, keys))
}

pub fn signed(
    offered: &mut Offered,
    withdrawn: &[Withdrawn],
    previous: Option<&[u8]>,
    published: &[Published],
    held: &Held,
    signer: &Signer,
) -> Result<Option<Vec<u8>>, String> {
    let last = last(previous, held);
    loop {
        if let Some((one, keys)) = &last
            && one.entries == offered.entries
            && one.withdrawn == withdrawn
            && *keys == held.list
        {
            return Ok(None);
        }
        let directory = Directory {
            issued: last
                .as_ref()
                .map_or(held.now, |(one, _)| held.now.max(one.issued + 1)),
            entries: offered.entries.clone(),
            withdrawn: withdrawn.to_vec(),
        };
        let body =
            to_sign(held.community()?, &directory).ok_or("the index could not be written")?;
        let index = Index {
            keys: held.list.clone(),
            directory: signer.sealed(body)?,
        };
        let bytes = serde_json::to_vec(&index).map_err(|e| e.to_string())?;
        let gone = unshown(&bytes, &directory, held)?;
        if gone.is_empty() {
            if read(&bytes, published, held)? != directory {
                return Err("the app would not show all of it".into());
            }
            return Ok(Some(bytes));
        }
        offered.entries.retain(|one| !gone.contains(&one.id));
        offered.left_out.extend(
            gone.iter()
                .map(|id| format!("{id}: the app would not show it")),
        );
    }
}

pub fn read(bytes: &[u8], published: &[Published], held: &Held) -> Result<Directory, String> {
    let directory = opened(bytes, held).map_err(|why| refused(&why))?;
    for entry in &directory.entries {
        for release in &entry.versions {
            let one = published
                .iter()
                .find(|one| delivered(release, &one.zip))
                .ok_or(format!(
                    "no package here is the {} {} the index names",
                    entry.id, release.version
                ))?;
            let seal = one.seal.as_deref().ok_or("a package came with no seal")?;
            admitted(&one.zip, seal, held.trust())?;
        }
    }
    Ok(directory)
}
