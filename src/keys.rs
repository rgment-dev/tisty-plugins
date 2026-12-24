use std::path::Path;

use jiff::civil::Date;
use jiff::tz::TimeZone;
use serde::de::DeserializeOwned;
use tisty_plugin::keys::{Keys, Roots, opened, to_sign};
use tisty_plugin::sealed::{Key, Sealed};
use tisty_plugin::trust::Trust;

use crate::key::{Signer, public_of};

const DAY: u64 = 24 * 60 * 60;
const NOTICE: u64 = 60 * DAY;
const LONGEST: u64 = 366 * DAY;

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

    pub fn community(&self) -> Result<&Key, String> {
        self.keys
            .for_community(self.now)
            .map_err(|why| format!("the list of keys names none to sign with: {why:?}"))
    }

    pub fn officials(&self) -> Result<&Key, String> {
        self.keys
            .for_officials(self.now)
            .map_err(|why| format!("the list of keys names none for Tisty's own plugins: {why:?}"))
    }

    pub fn runs_out(&self) -> Option<String> {
        let left = self.keys.until.saturating_sub(self.now);
        (left < NOTICE).then(|| {
            format!(
                "the keys run out in {} days: change them, or nothing more can be published nor installed",
                left / DAY
            )
        })
    }
}

pub fn write_roots(secrets: &Path, into: &Path) -> Result<(), String> {
    let roots = Roots {
        main: public_of(secrets, "main")?,
        spare: public_of(secrets, "spare")?,
    };
    write(into, "roots.json", &roots)
}

pub struct Change<'a> {
    pub community: Option<(&'a str, Date)>,
    pub officials: Option<&'a str>,
    pub revoke: &'a [String],
    pub by: &'a str,
    pub now: u64,
}

pub fn next(secrets: &Path, folder: &Path, change: &Change<'_>) -> Result<Keys, String> {
    if change.community.is_none() && change.officials.is_none() && change.revoke.is_empty() {
        return Err("name a new key, or one to take back".into());
    }
    let roots: Roots = read(folder, "roots.json")?.ok_or("write the roots first")?;
    let before = read::<Sealed>(folder, "list.json")?
        .map(|list| opened(&list, &roots).map_err(|e| format!("the list before: {e:?}")))
        .transpose()?;
    let mut keys = before.unwrap_or(Keys {
        serial: 0,
        until: 0,
        community: None,
        officials: None,
        revoked: Vec::new(),
        packages: Vec::new(),
    });
    for name in change.revoke {
        let leaked = match name.as_str() {
            "community" => keys
                .community
                .clone()
                .ok_or("the list in force names no key to take back")?,
            "officials" => keys
                .officials
                .clone()
                .ok_or("the list in force names no key of the officials to take back")?,
            _ => public_of(secrets, name)?,
        };
        if keys.community.as_ref() == Some(&leaked) {
            keys.community = None;
        }
        if keys.officials.as_ref() == Some(&leaked) {
            keys.officials = None;
        }
        keys.revoked.push(leaked);
    }
    if let Some((name, day)) = change.community {
        let key = public_of(secrets, name)?;
        if keys.community.as_ref() == Some(&key) {
            return Err(format!("{name} is the key in force: make another"));
        }
        let until = last_second(day)?;
        if keys.officials.is_some() && change.officials.is_none() && until > keys.until {
            return Err(
                "a later day is also of the key of the officials: name a new one too".into(),
            );
        }
        keys.community = Some(key);
        keys.until = until;
        if !(change.now..=change.now + LONGEST).contains(&keys.until) {
            return Err(format!("{day} is past, or more than a year away"));
        }
    }
    if let Some(name) = change.officials {
        let key = public_of(secrets, name)?;
        if keys.officials.as_ref() == Some(&key) {
            return Err(format!("{name} is the key in force: make another"));
        }
        keys.officials = Some(key);
    }
    keys.serial += 1;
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

fn last_second(day: Date) -> Result<u64, String> {
    let at = TimeZone::UTC
        .to_timestamp(day.at(23, 59, 59, 0))
        .map_err(|e| e.to_string())?;
    u64::try_from(at.as_second()).map_err(|e| e.to_string())
}
