use std::path::{Path, PathBuf};
use std::process::ExitCode;

use jiff::Timestamp;
use tisty_directory::index::{Listed, Published};
use tisty_directory::key::{self, Signer};
use tisty_directory::keys::{self, Change, Held};
use tisty_directory::sign::{Approved, Checked, sealed};
use tisty_directory::{index, package};
use tisty_plugin::directory::seal_of;

const USAGE: &str = "tisty-directory pack <folder> <out.zip>
tisty-directory seal <package.zip> <out.seal.json> --keys <folder> --sha256 <hex> --manifest <file> [--approved | --approved-before | --official]
tisty-directory index <folder of zips, seals and what is listed of each> <directory.json> <abouts.json> --keys <folder> --repository <owner/name> --withdrawn <file> [--previous <file>]
tisty-directory open <directory.json> <folder of zips and seals> --keys <folder>

On the maker's own computer, away from any server:
tisty-directory new-keys <folder> <name>... [--no-password]
tisty-directory roots <folder> <keys folder>
tisty-directory list <folder> <keys folder> [--community <name> --until <day>] [--officials <name>] [--revoke community|officials|<name>]... [--by main|spare]";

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

fn now() -> Result<u64, String> {
    u64::try_from(Timestamp::now().as_second()).map_err(|e| e.to_string())
}

fn held(said: &mut Said) -> Result<Held, String> {
    let held = Held::at(Path::new(&said.needed("--keys")?), now()?)?;
    if let Some(soon) = held.runs_out() {
        eprintln!("::warning::{soon}");
    }
    Ok(held)
}

fn published(folder: &str) -> Result<Vec<Published>, String> {
    let mut paths: Vec<PathBuf> = std::fs::read_dir(folder)
        .map_err(|e| format!("{folder}: {e}"))?
        .map(|one| one.map(|it| it.path()).map_err(|e| e.to_string()))
        .collect::<Result<_, _>>()?;
    paths.retain(|one| one.extension().is_some_and(|it| it == "zip"));
    paths.sort();
    let mut all = Vec::new();
    for zip in paths {
        let seal = PathBuf::from(seal_of(&zip.to_string_lossy()));
        let seal = seal.exists().then(|| read(&seal)).transpose()?;
        all.push(Published {
            name: zip
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
            listed: listed(&zip),
            zip: read(&zip)?,
            seal,
        });
    }
    Ok(all)
}

fn listed(zip: &Path) -> Option<Listed> {
    let said = std::fs::read(format!("{}.listed.json", zip.display())).ok()?;
    serde_json::from_slice(&said).ok()
}

fn pack(said: Said) -> Result<String, String> {
    let [folder, out] = said.rest()?;
    let (bytes, facts) = package::packed(Path::new(&folder))?;
    write(&out, &bytes)?;
    serde_json::to_string(&facts).map_err(|e| e.to_string())
}

fn seal(mut said: Said) -> Result<String, String> {
    let held = held(&mut said)?;
    let sha256 = said.needed("--sha256")?;
    let manifest = read(said.needed("--manifest")?)?;
    let named = [
        ("--approved", Approved::ByModerator),
        ("--approved-before", Approved::Before),
        ("--official", Approved::ByOwner),
    ];
    let approved = named
        .into_iter()
        .find_map(|(flag, by)| said.flag(flag).then_some(by));
    let [package, out] = said.rest()?;
    let checked = Checked {
        sha256: &sha256,
        manifest: &manifest,
        approved,
    };
    let seal = sealed(&read(&package)?, &checked, &held, &Signer::from_env()?)?;
    write(&out, &seal)?;
    Ok(format!("sealed {package}"))
}

fn indexed(mut said: Said) -> Result<String, String> {
    let held = held(&mut said)?;
    let repository = said.needed("--repository")?;
    let withdrawn = index::withdrawals(&read(said.needed("--withdrawn")?)?)?;
    let previous = said.option("--previous")?.map(read).transpose()?;
    let [folder, out, abouts] = said.rest()?;
    let packages = published(&folder)?;
    let mut offered = index::offered(&packages, &withdrawn, &repository, &held);
    let signed = index::signed(
        &mut offered,
        &withdrawn,
        previous.as_deref(),
        &packages,
        &repository,
        &held,
        &Signer::from_env()?,
    );
    for one in &offered.left_out {
        eprintln!("::warning::left out of the index: {one}");
    }
    match signed? {
        Some(signed) => {
            write(&out, &signed.directory)?;
            if let Some(said) = signed.abouts {
                write(&abouts, &said)?;
            }
            Ok(format!("signed, with {} plugins", offered.entries.len()))
        }
        None => Ok("unchanged".into()),
    }
}

fn open(mut said: Said) -> Result<String, String> {
    let held = held(&mut said)?;
    let [directory, folder] = said.rest()?;
    let directory = index::read(&read(directory)?, &published(&folder)?, &held)?;
    serde_json::to_string_pretty(&directory).map_err(|e| e.to_string())
}

fn new_keys(mut said: Said) -> Result<String, String> {
    let open = said.flag("--no-password");
    let mut names = said.0.into_iter();
    let folder = names.next().ok_or(USAGE)?;
    let names: Vec<String> = names.collect();
    if names.is_empty() {
        return Err(USAGE.into());
    }
    for name in &names {
        key::made(Path::new(&folder), name, open)?;
    }
    Ok(format!("made {} in {folder}", names.join(", ")))
}

fn roots(said: Said) -> Result<String, String> {
    let [secrets, into] = said.rest()?;
    keys::write_roots(Path::new(&secrets), Path::new(&into))?;
    Ok(format!("wrote {into}/roots.json"))
}

fn list(mut said: Said) -> Result<String, String> {
    let (name, until) = (said.option("--community")?, said.option("--until")?);
    let community = match (&name, &until) {
        (Some(name), Some(day)) => {
            let day = day.parse().map_err(|_| format!("{day} is no day"))?;
            Some((name.as_str(), day))
        }
        (None, None) => None,
        _ => return Err("--community and --until go together".into()),
    };
    let officials = said.option("--officials")?;
    let mut revoke = Vec::new();
    while let Some(one) = said.option("--revoke")? {
        revoke.push(one);
    }
    let by = said.option("--by")?.unwrap_or("main".to_owned());
    let [secrets, folder] = said.rest()?;
    let change = Change {
        community,
        officials: officials.as_deref(),
        revoke: &revoke,
        by: &by,
        now: now()?,
    };
    let keys = keys::next(Path::new(&secrets), Path::new(&folder), &change)?;
    Ok(format!("signed list {} with {by}", keys.serial))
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
        "seal" => seal(said),
        "index" => indexed(said),
        "open" => open(said),
        "new-keys" => new_keys(said),
        "roots" => roots(said),
        "list" => list(said),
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
