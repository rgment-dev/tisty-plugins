use tisty_plugin::archive::{LIMITS, contents};
use tisty_plugin::manifest;
use tisty_plugin::package::Package;
use tisty_plugin::permission::Class;
use tisty_plugin::trust::{Level, to_sign};

use crate::key::Signer;
use crate::keys::Held;
use crate::package::{admitted, facts};

/// What a package is held to before it is signed, all of it said by jobs that ran none of its code.
pub struct Checked<'a> {
    pub sha256: &'a str,
    pub manifest: &'a [u8],
    pub approved: bool,
}

/// The seal that goes beside the package, whose bytes stay as they were checked. Nothing in it is run, and it is
/// judged once more as an install would.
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
    if facts.class >= Class::Risky && !checked.approved {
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
    let level = if checked.approved {
        Level::Reviewed
    } else {
        Level::Listed
    };
    let body = to_sign(held.community()?, level, &said, &package)
        .ok_or("the seal could not be written")?;
    let seal = serde_json::to_vec(&signer.sealed(body)?).map_err(|e| e.to_string())?;
    // The key here may not be the one the list names, and then there is nothing to publish.
    admitted(bytes, &seal, held.trust())?;
    Ok(seal)
}
