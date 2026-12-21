use std::collections::BTreeMap;

use semver::Version;
use serde::Deserialize;
use tisty_plugin::archive::{LIMITS, contents};
use tisty_plugin::directory::{
    self, Directory, Entry, Index, Reason, Shown, Withdrawn, delivered, to_sign,
};
use tisty_plugin::package::{MANIFEST, sha256};
use tisty_plugin::twice::Sealed;

use crate::key::Signer;
use crate::keys::Held;
use crate::package::admitted;

const EVERY: &str = "*";
const MOST_PRINTS: usize = 200;

pub struct Published {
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

/// The newest version of each plugin. One whose seal does not hold leaves its plugin out, never the rest of the index:
/// after a leak the index goes out before each package is sealed again.
pub fn offered(
    published: &[Published],
    withdrawn: &[Withdrawn],
    repository: &str,
    held: &Held,
) -> Result<Offered, String> {
    let mut versions: BTreeMap<String, Vec<(Version, &Published)>> = BTreeMap::new();
    for one in published {
        let said = named(&one.zip)?;
        if !is_withdrawn(&said.id, &said.version.to_string(), withdrawn) {
            let each = versions.entry(said.id).or_default();
            each.push((said.version, one));
        }
    }
    let mut offered = Offered::default();
    for (id, mut each) in versions {
        each.sort_by(|(a, _), (b, _)| b.cmp(a));
        let mut each = each.into_iter();
        let Some((version, newest)) = each.next() else {
            continue;
        };
        match entry(newest, repository, held) {
            Ok(mut entry) => {
                let older = each.filter_map(|(_, one)| {
                    let admission = admitted(&one.zip, one.seal.as_deref()?, held.trust());
                    admission.ok().map(|it| it.print().to_owned())
                });
                entry.prints.extend(older.take(MOST_PRINTS - 1));
                offered.entries.push(entry);
            }
            Err(why) => offered.left_out.push(format!("{id} {version}: {why}")),
        }
    }
    Ok(offered)
}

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

fn entry(one: &Published, repository: &str, held: &Held) -> Result<Entry, String> {
    let seal = one.seal.as_deref().ok_or("its release carries no seal")?;
    let admission = admitted(&one.zip, seal, held.trust())?;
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
        sha256: sha256(&one.zip),
        size: one.zip.len() as u64,
        prints: vec![admission.print().to_owned()],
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

fn opened(bytes: &[u8], held: &Held) -> Result<Directory, String> {
    let here = directory::Held {
        roots: Some(&held.roots),
        keys: Some(&held.keys),
        floor: None,
        clock: held.now,
    };
    directory::read(bytes, &here)
        .directory
        .map(|(directory, _)| directory)
        .map_err(|e| format!("the app would refuse it: {e:?}"))
}

// One another key signed, or dated far ahead, counts for nothing: a leaked key may have left it.
fn last(previous: Option<&[u8]>, held: &Held) -> Option<(Directory, Sealed)> {
    let bytes = previous?;
    let keys = serde_json::from_slice::<Index>(bytes).ok()?.keys;
    Some((opened(bytes, held).ok()?, keys))
}

/// The index, signed and read back as the app reads it. None when it would say what the last one said.
pub fn signed(
    entries: Vec<Entry>,
    withdrawn: Vec<Withdrawn>,
    previous: Option<&[u8]>,
    published: &[Published],
    held: &Held,
    signer: &Signer,
) -> Result<Option<Vec<u8>>, String> {
    let last = last(previous, held);
    if let Some((one, keys)) = &last
        && one.entries == entries
        && one.withdrawn == withdrawn
        && *keys == held.list
    {
        return Ok(None);
    }
    let directory = Directory {
        issued: last.map_or(held.now, |(one, _)| held.now.max(one.issued + 1)),
        entries,
        withdrawn,
    };
    let body = to_sign(held.community()?, &directory).ok_or("the index could not be written")?;
    let index = Index {
        keys: held.list.clone(),
        directory: signer.sealed(body)?,
    };
    let bytes = serde_json::to_vec(&index).map_err(|e| e.to_string())?;
    if read(&bytes, published, held)? != directory {
        return Err("the app would not show all of it".into());
    }
    Ok(Some(bytes))
}

/// Read as the app does: the keys, both signatures, each entry, and the bytes and the seal each one promises.
pub fn read(bytes: &[u8], published: &[Published], held: &Held) -> Result<Directory, String> {
    let directory = opened(bytes, held)?;
    for entry in &directory.entries {
        let one = published
            .iter()
            .find(|one| delivered(entry, &one.zip))
            .ok_or(format!(
                "no package here is the {} {} the index names",
                entry.id, entry.version
            ))?;
        let seal = one.seal.as_deref().ok_or("a package came with no seal")?;
        admitted(&one.zip, seal, held.trust())?;
    }
    Ok(directory)
}
