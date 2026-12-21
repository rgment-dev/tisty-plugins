use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use tempfile::TempDir;
use tisty_plugin::twice::{Pair, Sealed};

pub const ED: &str = "TISTY_COMMUNITY_ED";
pub const PQ: &str = "TISTY_COMMUNITY_PQ";
pub const PASSWORD: &str = "TISTY_COMMUNITY_PASSWORD";
const MINISIGN: &str = "MINISIGN";

/// The two secret keys that sign together, as minisign keeps them, and what opens them.
pub struct Signer {
    ed: PathBuf,
    pq: PathBuf,
    /// None asks at the terminal, so a password is never written anywhere.
    password: Option<String>,
    _room: Option<TempDir>,
}

fn minisign() -> Command {
    Command::new(std::env::var(MINISIGN).unwrap_or_else(|_| "minisign".to_owned()))
}

impl Signer {
    pub fn from_env() -> Result<Self, String> {
        let said = |name: &str| std::env::var(name).map_err(|_| format!("{name} is not set"));
        let room = tempfile::tempdir().map_err(|e| e.to_string())?;
        let (ed, pq) = (room.path().join("ed"), room.path().join("pq"));
        kept(&ed, &said(ED)?)?;
        kept(&pq, &said(PQ)?)?;
        Ok(Self {
            ed,
            pq,
            password: Some(said(PASSWORD)?),
            _room: Some(room),
        })
    }

    pub fn at(folder: &Path, name: &str) -> Self {
        Self {
            ed: folder.join(format!("{name}.ed")),
            pq: folder.join(format!("{name}.pq")),
            password: None,
            _room: None,
        }
    }

    pub fn sealed(&self, body: String) -> Result<Sealed, String> {
        let room = tempfile::tempdir().map_err(|e| e.to_string())?;
        let said = room.path().join("body");
        std::fs::write(&said, &body).map_err(|e| e.to_string())?;
        let signed = |key: &Path| -> Result<String, String> {
            let out = room.path().join("signature");
            let mut asked = minisign();
            asked.args(["-S", "-t", "tisty plugins", "-s"]).arg(key);
            asked.arg("-m").arg(&said).arg("-x").arg(&out);
            run(asked, self.password.as_deref())?;
            std::fs::read_to_string(&out).map_err(|e| e.to_string())
        };
        Ok(Sealed {
            ed: signed(&self.ed)?,
            pq: signed(&self.pq)?,
            body,
        })
    }
}

fn run(mut asked: Command, password: Option<&str>) -> Result<(), String> {
    asked.stdout(Stdio::null());
    if password.is_some() {
        asked.stdin(Stdio::piped()).stderr(Stdio::piped());
    }
    let mut child = asked
        .spawn()
        .map_err(|e| format!("minisign could not be run: {e}"))?;
    if let (Some(password), Some(mut into)) = (password, child.stdin.take()) {
        // A key made with no password closes the door before reading one.
        let _ = writeln!(into, "{password}");
    }
    let done = child.wait_with_output().map_err(|e| e.to_string())?;
    if done.status.success() {
        return Ok(());
    }
    Err(format!(
        "minisign refused: {}",
        String::from_utf8_lossy(&done.stderr).trim()
    ))
}

fn kept_in_git(folder: &Path) -> bool {
    folder.ancestors().any(|one| one.join(".git").exists())
}

/// Makes the pair called `name` in `folder`. minisign asks for the password itself, unless it is to have none.
pub fn made(folder: &Path, name: &str, open: bool) -> Result<(), String> {
    std::fs::create_dir_all(folder).map_err(|e| format!("{}: {e}", folder.display()))?;
    let folder = std::path::absolute(folder).map_err(|e| e.to_string())?;
    if kept_in_git(&folder) {
        return Err("that folder is inside a git repository: choose one that is not".into());
    }
    for (kind, more) in [("ed", Some("-E")), ("pq", None)] {
        let secret = folder.join(format!("{name}.{kind}"));
        let public = folder.join(format!("{name}.{kind}.pub"));
        if secret.exists() || public.exists() {
            return Err(format!("{} is there already", secret.display()));
        }
        if !open {
            eprintln!("a password for {name}.{kind}:");
        }
        let mut asked = minisign();
        asked.arg("-G").args(more).args(open.then_some("-W"));
        asked.arg("-p").arg(&public).arg("-s").arg(&secret);
        run(asked, None)?;
    }
    pair(&folder, name).map(drop)
}

pub fn pair(folder: &Path, name: &str) -> Result<Pair, String> {
    let public = |kind: &str| -> Result<String, String> {
        let at = folder.join(format!("{name}.{kind}.pub"));
        let said = std::fs::read_to_string(&at).map_err(|e| format!("{}: {e}", at.display()))?;
        let key = said.lines().nth(1).map(|one| one.trim().to_owned());
        key.ok_or(format!("{} is not a public key", at.display()))
    };
    let pair = Pair {
        ed: public("ed")?,
        pq: public("pq")?,
    };
    if pair.print().is_none() {
        return Err(format!("{name} is not an Ed25519 key and an SLH-DSA one"));
    }
    Ok(pair)
}

fn kept(path: &Path, said: &str) -> Result<(), String> {
    let mut open = std::fs::OpenOptions::new();
    open.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut open, 0o600);
    open.open(path)
        .and_then(|mut file| writeln!(file, "{}", said.trim_end()))
        .map_err(|e| format!("{}: {e}", path.display()))
}
