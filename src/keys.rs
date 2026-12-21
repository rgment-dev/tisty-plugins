use std::path::Path;

use jiff::civil::Date;
use jiff::tz::TimeZone;
use serde::de::DeserializeOwned;
use tisty_plugin::keys::{Keys, Roots, opened, to_sign};
use tisty_plugin::trust::Trust;
use tisty_plugin::twice::{Pair, Sealed};

use crate::key::{Signer, pair};

const DAY: u64 = 24 * 60 * 60;
const NOTICE: u64 = 60 * DAY;

pub struct Held {
    pub roots: Roots,
    pub list: Sealed,
    pub keys: Keys,
    pub now: u64,
}

fn read<T: DeserializeOwned>(folder: &Path, name: &str) -> Result<Option<T>, String> {
    let at = folder.join(name);
    let bytes = std::fs::read(&at).map_err(|e| format!("{}: {e}", at.display()))?;
    serde_json::from_slice(&bytes).map_err(|e| format!("{}: {e}", at.display()))
}

fn write(folder: &Path, name: &str, said: &impl serde::Serialize) -> Result<(), String> {
    let mut bytes = serde_json::to_vec_pretty(said).map_err(|e| e.to_string())?;
    bytes.push(b'\n');
    let at = folder.join(name);
    std::fs::write(&at, bytes).map_err(|e| format!("{}: {e}", at.display()))
}

impl Held {
    pub fn at(folder: &Path, now: u64) -> Result<Self, String> {
        let roots = read(folder, "roots.json")?.ok_or("Tisty holds no roots yet")?;
        let list: Sealed = read(folder, "list.json")?.ok_or("Tisty holds no list of keys yet")?;
        let keys = opened(&list, &roots).map_err(|e| format!("the list of keys: {e:?}"))?;
        Ok(Self {
            roots,
            list,
            keys,
            now,
        })
    }

    pub fn trust(&self) -> Trust<'_> {
        Trust {
            keys: Some(&self.keys),
            now: self.now,
        }
    }

    pub fn community(&self) -> Result<&Pair, String> {
        self.keys
            .for_community(self.now)
            .map_err(|why| format!("the list of keys names none to sign with: {why:?}"))
    }

    pub fn runs_out(&self) -> Option<String> {
        let left = self.keys.until.saturating_sub(self.now);
        (left < NOTICE).then(|| {
            format!(
                "the community's key runs out in {} days: sign a new list, or nothing more can be published nor installed",
                left / DAY
            )
        })
    }
}

pub fn write_roots(secrets: &Path, into: &Path) -> Result<(), String> {
    let roots = Roots {
        main: pair(secrets, "main")?,
        spare: pair(secrets, "spare")?,
    };
    write(into, "roots.json", &roots)
}

pub struct Change<'a> {
    pub until: Date,
    pub community: Option<&'a str>,
    pub official: Option<&'a str>,
    /// `community` and `official` are the pairs the list in force names, whose files may be long gone. Any other is a file.
    pub revoke: &'a [String],
    pub by: &'a str,
}

pub fn next(secrets: &Path, folder: &Path, change: &Change<'_>) -> Result<Keys, String> {
    let roots: Roots = read(folder, "roots.json")?.ok_or("write the roots first")?;
    let before = read::<Sealed>(folder, "list.json")?
        .map(|list| opened(&list, &roots).map_err(|e| format!("the list before: {e:?}")))
        .transpose()?;
    let mut keys = before.unwrap_or(Keys {
        serial: 0,
        until: 0,
        community: None,
        official: None,
        revoked: Vec::new(),
    });
    let leaked = change
        .revoke
        .iter()
        .map(|name| match name.as_str() {
            "community" => in_force(keys.community.as_ref(), name),
            "official" => in_force(keys.official.as_ref(), name),
            _ => pair(secrets, name),
        })
        .collect::<Result<Vec<_>, _>>()?;
    keys.serial += 1;
    keys.until = last_second(change.until)?;
    if let Some(name) = change.community {
        keys.community = Some(pair(secrets, name)?);
    }
    if let Some(name) = change.official {
        keys.official = Some(pair(secrets, name)?);
    }
    keys.revoked.extend(leaked);
    // A leaked key goes even when nothing takes its place yet.
    let revoked = keys.revoked.clone();
    for signing in [&mut keys.community, &mut keys.official] {
        if signing.as_ref().is_some_and(|one| revoked.contains(one)) {
            *signing = None;
        }
    }
    let root = match change.by {
        "main" => &roots.main,
        "spare" => &roots.spare,
        _ => return Err("only main or spare signs a list".into()),
    };
    let body = to_sign(root, &keys).ok_or("the list could not be written")?;
    let list = Signer::at(secrets, change.by).sealed(body)?;
    opened(&list, &roots).map_err(|e| format!("no Tisty would take that list: {e:?}"))?;
    write(folder, "list.json", &list)?;
    Ok(keys)
}

fn in_force(pair: Option<&Pair>, role: &str) -> Result<Pair, String> {
    pair.cloned().ok_or(format!(
        "the list in force names no {role} key to take back"
    ))
}

fn last_second(day: Date) -> Result<u64, String> {
    let at = TimeZone::UTC
        .to_timestamp(day.at(23, 59, 59, 0))
        .map_err(|e| e.to_string())?;
    u64::try_from(at.as_second()).map_err(|e| e.to_string())
}
