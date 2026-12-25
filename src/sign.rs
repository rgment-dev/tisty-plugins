use tisty_plugin::archive::{LIMITS, contents};
use tisty_plugin::manifest;
use tisty_plugin::package::Package;
use tisty_plugin::permission::Class;
use tisty_plugin::reserved;
use tisty_plugin::trust::{Level, to_sign};

use crate::key::Signer;
use crate::keys::Held;
use crate::package::{admitted, facts};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Approved {
    ByModerator,
    Before,
    ByOwner,
}

pub struct Checked<'a> {
    pub sha256: &'a str,
    pub manifest: &'a [u8],
    pub approved: Option<Approved>,
}

pub fn sealed(
    bytes: &[u8],
    checked: &Checked<'_>,
    held: &Held,
    signer: &Signer,
) -> Result<Vec<u8>, String> {
    let facts = facts(bytes)?;
    if facts.sha256 != checked.sha256 {
        return Err(format!(
            "the package is {}, and the one checked was {}",
            facts.sha256, checked.sha256
        ));
    }
    let official = reserved(&facts.id);
    if official != (checked.approved == Some(Approved::ByOwner)) {
        return Err(if official {
            format!(
                "{} is an id of Tisty's own, and its owner did not approve it",
                facts.id
            )
        } else {
            format!("{} is not an id of Tisty's own", facts.id)
        });
    }
    let alone = match checked.approved {
        None => Class::Medium,
        Some(Approved::Before) => Class::Risky,
        Some(_) => Class::Critical,
    };
    if facts.class > alone {
        return Err(format!(
            "{} asks for a {} permission, and nobody approved it",
            facts.id,
            facts.class.name()
        ));
    }
    let files = contents(bytes, LIMITS).map_err(|e| e.to_string())?;
    let package = Package::from_contents(files).map_err(|e| e.to_string())?;
    if package.manifest() != checked.manifest {
        return Err("the package's manifest.json is not the one merged in Tisty".into());
    }
    let said = manifest::read(package.manifest()).map_err(|e| e.to_string())?;
    let level = match checked.approved {
        Some(Approved::ByModerator | Approved::ByOwner) => Level::Reviewed,
        Some(Approved::Before) | None => Level::Listed,
    };
    let key = held.of(&facts.id)?;
    let body = to_sign(key, level, &said, &package).ok_or("the seal could not be written")?;
    let seal = serde_json::to_vec(&signer.sealed(body)?).map_err(|e| e.to_string())?;
    admitted(bytes, &seal, held.trust())?;
    Ok(seal)
}
