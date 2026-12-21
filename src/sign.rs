use tisty_plugin::archive::{LIMITS, contents};
use tisty_plugin::manifest;
use tisty_plugin::package::{LISTING, Package, REVIEW};
use tisty_plugin::permission::Class;
use tisty_plugin::trust::{Roots, listed};

use crate::key::Signer;
use crate::package::{admitted, facts, zipped};

/// What a package is held to before it is signed, all of it said by jobs that ran none of its code.
pub struct Checked<'a> {
    pub sha256: &'a str,
    /// The manifest as it was merged in Tisty.
    pub manifest: &'a [u8],
    /// The maker's own signature over this very package, for what only a review opens.
    pub review: Option<&'a [u8]>,
    pub approved: bool,
    /// The root that review answers to.
    pub maker: &'a str,
}

/// The same package with the directory's seal in it. Nothing in it is run, and it is judged once more as an install would.
pub fn signed(bytes: &[u8], checked: &Checked<'_>, signer: &Signer) -> Result<Vec<u8>, String> {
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
    let mut files = contents(bytes, LIMITS).map_err(|e| e.to_string())?;
    if files.contains_key(LISTING) || files.contains_key(REVIEW) {
        return Err("the package came with a seal on it".into());
    }
    let bare = Package::from_contents(files.clone()).map_err(|e| e.to_string())?;
    if bare.manifest() != checked.manifest {
        return Err("the package's manifest.json is not the one merged in Tisty".into());
    }
    let said = manifest::read(bare.manifest()).map_err(|e| e.to_string())?;
    let seal = listed(&signer.key, &signer.certificate, &said, &bare)
        .ok_or("the package could not be signed")?;
    files.insert(
        LISTING.to_owned(),
        serde_json::to_vec(&seal).map_err(|e| e.to_string())?,
    );
    if let Some(review) = checked.review {
        files.insert(REVIEW.to_owned(), review.to_vec());
    }
    let out = zipped(&files)?;
    let roots = Roots {
        maker: checked.maker,
        directory: signer.root(),
    };
    admitted(&out, roots).map_err(|why| {
        if checked.review.is_none() && facts.class == Class::Critical {
            format!(
                "{why}. A critical permission needs the maker's review of {}",
                facts.print
            )
        } else {
            why
        }
    })?;
    Ok(out)
}
