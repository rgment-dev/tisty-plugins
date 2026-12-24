use std::collections::BTreeMap;
use std::io::{Cursor, Write};
use std::path::Path;

use serde::Serialize;
use tisty_plugin::archive::{LIMITS, contents};
use tisty_plugin::manifest::{self, Manifest};
use tisty_plugin::package::{Package, sha256};
use tisty_plugin::permission::Class;
use tisty_plugin::runs::Here;
use tisty_plugin::trust::{Provenance, Trust, vouched, vouched_own};
use tisty_plugin::{Admission, admit_on, reserved};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, DateTime, ZipWriter};

pub type Contents = BTreeMap<String, Vec<u8>>;

#[derive(Debug, Serialize)]
pub struct Facts {
    pub id: String,
    pub version: String,
    pub sha256: String,
    pub size: u64,
    pub print: String,
    pub class: Class,
}

pub fn gathered(folder: &Path) -> Result<Contents, String> {
    let mut into = Contents::new();
    let kind = std::fs::symlink_metadata(folder)
        .map_err(|e| format!("{}: {e}", folder.display()))?
        .file_type();
    if !kind.is_dir() {
        return Err("the package is not a folder".into());
    }
    walk(folder, folder, &mut into)?;
    Ok(into)
}

fn walk(root: &Path, at: &Path, into: &mut Contents) -> Result<(), String> {
    for entry in std::fs::read_dir(at).map_err(|e| format!("{}: {e}", at.display()))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        let name = path
            .strip_prefix(root)
            .map_err(|e| e.to_string())?
            .to_str()
            .ok_or("the package has a file whose name is not text")?
            .replace(std::path::MAIN_SEPARATOR, "/");
        let said = entry.metadata().map_err(|e| format!("{name}: {e}"))?;
        if said.is_dir() {
            walk(root, &path, into)?;
            continue;
        }
        if !said.is_file() {
            return Err(format!(
                "{name} is not a plain file, and a plugin carries only files"
            ));
        }
        if said.len() > LIMITS.file_bytes || into.len() >= LIMITS.files {
            return Err(format!(
                "{name} is past what a package may hold, in size or in number of files"
            ));
        }
        into.insert(
            name.clone(),
            std::fs::read(&path).map_err(|e| format!("{name}: {e}"))?,
        );
    }
    Ok(())
}

pub fn zipped(files: &Contents) -> Result<Vec<u8>, String> {
    let plain = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .last_modified_time(DateTime::default())
        .unix_permissions(0o644);
    let mut out = ZipWriter::new(Cursor::new(Vec::new()));
    for (path, bytes) in files {
        out.start_file(path.as_str(), plain)
            .map_err(|e| e.to_string())?;
        out.write_all(bytes).map_err(|e| e.to_string())?;
    }
    let bytes = out.finish().map_err(|e| e.to_string())?.into_inner();
    contents(&bytes, LIMITS).map_err(|e| e.to_string())?;
    Ok(bytes)
}

fn riskiest(said: &Manifest) -> Class {
    said.permissions
        .iter()
        .map(|one| one.rule.class)
        .max()
        .unwrap_or(Class::Minimal)
}

pub fn facts(bytes: &[u8]) -> Result<Facts, String> {
    let package = Package::from_contents(contents(bytes, LIMITS).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    let said = manifest::read(package.manifest()).map_err(|e| e.to_string())?;
    if !said.version.build.is_empty() {
        return Err(format!(
            "the version {} carries build metadata, which the directory does not take",
            said.version
        ));
    }
    Ok(Facts {
        id: said.id.clone(),
        version: said.version.to_string(),
        sha256: sha256(bytes),
        size: bytes.len() as u64,
        print: package.print(),
        class: riskiest(&said),
    })
}

pub fn packed(folder: &Path) -> Result<(Vec<u8>, Facts), String> {
    let bytes = zipped(&gathered(folder)?)?;
    let facts = facts(&bytes)?;
    Ok((bytes, facts))
}

pub fn admitted(bytes: &[u8], seal: &[u8], trust: Trust<'_>) -> Result<Admission, String> {
    let package = Package::from_contents(contents(bytes, LIMITS).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())?;
    let said = manifest::read(package.manifest()).map_err(|e| e.to_string())?;
    let refused = |e: tisty_plugin::Refusal| format!("{}: {e}", said.id);
    let vouched = if reserved(&said.id) {
        vouched_own(&package, seal, trust).map_err(refused)?;
        Provenance::ReviewedToChangeTisty.into()
    } else {
        vouched(&package, Some(seal), trust).map_err(refused)?
    };
    let mut admission = None;
    for system in &said.platforms {
        let here = Here {
            system: Some(*system),
            ..Here::now()
        };
        admission = Some(admit_on(&package, vouched.clone(), &here).map_err(refused)?);
    }
    admission.ok_or("the manifest names no system".to_owned())
}
