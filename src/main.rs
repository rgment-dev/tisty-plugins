use std::path::{Path, PathBuf};
use std::process::ExitCode;

use jiff::Timestamp;
use tisty_directory::key::{self, Signer};
use tisty_directory::sign::{Checked, signed};
use tisty_directory::{MAKER_ROOT, index, package};
use tisty_plugin::trust::Roots;

const USAGE: &str = "tisty-directory pack <folder> <out.zip>
tisty-directory sign <package.zip> <out.zip> --sha256 <hex> --manifest <file> [--review <file>] [--approved]
tisty-directory index <folder of zips> <out.json> --repository <owner/name> --withdrawn <file> [--previous <file>]
tisty-directory open <directory.json> <folder of zips> --root <root>
tisty-directory new-key <folder>";

struct Said(Vec<String>);

impl Said {
    fn flag(&mut self, name: &str) -> bool {
        let at = self.0.iter().position(|one| one == name);
        at.map(|at| self.0.remove(at)).is_some()
    }

    fn option(&mut self, name: &str) -> Result<Option<String>, String> {
        let Some(at) = self.0.iter().position(|one| one == name) else {
            return Ok(None);
        };
        if at + 1 >= self.0.len() {
            return Err(format!("{name} says nothing"));
        }
        self.0.remove(at);
        Ok(Some(self.0.remove(at)))
    }

    fn needed(&mut self, name: &str) -> Result<String, String> {
        self.option(name)?.ok_or(format!("{name} is missing"))
    }

    fn rest<const N: usize>(self) -> Result<[String; N], String> {
        self.0.try_into().map_err(|_| USAGE.to_owned())
    }
}

fn read(path: impl AsRef<Path>) -> Result<Vec<u8>, String> {
    let path = path.as_ref();
    std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()))
}

fn write(path: &str, bytes: &[u8]) -> Result<(), String> {
    std::fs::write(path, bytes).map_err(|e| format!("{path}: {e}"))
}

fn zips(folder: &str) -> Result<Vec<Vec<u8>>, String> {
    let mut paths: Vec<PathBuf> = std::fs::read_dir(folder)
        .map_err(|e| format!("{folder}: {e}"))?
        .map(|one| one.map(|it| it.path()).map_err(|e| e.to_string()))
        .collect::<Result<_, _>>()?;
    paths.retain(|one| one.extension().is_some_and(|it| it == "zip"));
    paths.sort();
    paths.iter().map(read).collect()
}

fn pack(said: Said) -> Result<String, String> {
    let [folder, out] = said.rest()?;
    let (bytes, facts) = package::packed(Path::new(&folder))?;
    write(&out, &bytes)?;
    serde_json::to_string(&facts).map_err(|e| e.to_string())
}

fn sign(mut said: Said) -> Result<String, String> {
    let sha256 = said.needed("--sha256")?;
    let manifest = read(said.needed("--manifest")?)?;
    let review = said.option("--review")?.map(read).transpose()?;
    let approved = said.flag("--approved");
    let [package, out] = said.rest()?;
    let checked = Checked {
        sha256: &sha256,
        manifest: &manifest,
        review: review.as_deref(),
        approved,
        maker: MAKER_ROOT,
    };
    let bytes = signed(&read(package)?, &checked, &Signer::from_env()?)?;
    write(&out, &bytes)?;
    serde_json::to_string(&package::facts(&bytes)?).map_err(|e| e.to_string())
}

fn indexed(mut said: Said) -> Result<String, String> {
    let repository = said.needed("--repository")?;
    let withdrawn = index::withdrawals(&read(said.needed("--withdrawn")?)?)?;
    let previous = said.option("--previous")?.map(read).transpose()?;
    let [folder, out] = said.rest()?;
    let signer = Signer::from_env()?;
    let packages = zips(&folder)?;
    let roots = Roots {
        maker: MAKER_ROOT,
        directory: signer.root(),
    };
    let entries = index::entries(&packages, &withdrawn, &repository, roots)?;
    let offered = entries.len();
    let now = u64::try_from(Timestamp::now().as_second()).map_err(|e| e.to_string())?;
    match index::signed(entries, previous.as_deref(), &packages, now, &signer)? {
        Some(bytes) => {
            write(&out, &bytes)?;
            Ok(format!("signed, with {offered} plugins"))
        }
        None => Ok("unchanged".into()),
    }
}

fn open(mut said: Said) -> Result<String, String> {
    let root = said.needed("--root")?;
    let [directory, folder] = said.rest()?;
    let directory = index::read(&read(directory)?, &root, &zips(&folder)?)?;
    serde_json::to_string_pretty(&directory).map_err(|e| e.to_string())
}

fn new_key(said: Said) -> Result<String, String> {
    let [folder] = said.rest()?;
    key::made(Path::new(&folder), Timestamp::now())
}

fn main() -> ExitCode {
    let mut args: Vec<String> = std::env::args().skip(1).collect();
    let command = if args.is_empty() {
        String::new()
    } else {
        args.remove(0)
    };
    let said = Said(args);
    let done = match command.as_str() {
        "pack" => pack(said),
        "sign" => sign(said),
        "index" => indexed(said),
        "open" => open(said),
        "new-key" => new_key(said),
        _ => Err(USAGE.to_owned()),
    };
    match done {
        Ok(said) => {
            println!("{said}");
            ExitCode::SUCCESS
        }
        Err(why) => {
            eprintln!("{why}");
            ExitCode::FAILURE
        }
    }
}
