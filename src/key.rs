use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use tempfile::TempDir;
use tisty_plugin::sealed::{Key, Sealed};

pub const KEY: &str = "TISTY_COMMUNITY_KEY";
pub const PASSWORD: &str = "TISTY_COMMUNITY_PASSWORD";
const MINISIGN: &str = "MINISIGN";

/// A secret key as minisign keeps it, and what opens it.
pub struct Signer {
    key: PathBuf,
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
        let key = room.path().join("key");
        kept(&key, &said(KEY)?)?;
        Ok(Self {
            key,
            password: Some(said(PASSWORD)?),
            _room: Some(room),
        })
    }

    pub fn at(folder: &Path, name: &str) -> Self {
        Self {
            key: folder.join(format!("{name}.secret")),
            password: None,
            _room: None,
        }
    }

    pub fn sealed(&self, body: String) -> Result<Sealed, String> {
        let room = tempfile::tempdir().map_err(|e| e.to_string())?;
        let (said, out) = (room.path().join("body"), room.path().join("signature"));
        std::fs::write(&said, &body).map_err(|e| e.to_string())?;
        let mut asked = minisign();
        asked
            .args(["-S", "-t", "tisty plugins", "-s"])
            .arg(&self.key);
        asked.arg("-m").arg(&said).arg("-x").arg(&out);
        run(asked, self.password.as_deref())?;
        Ok(Sealed {
            signature: std::fs::read_to_string(&out).map_err(|e| e.to_string())?,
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

/// Makes the key called `name` in `folder`. minisign asks for the password itself, unless it is to have none.
pub fn made(folder: &Path, name: &str, open: bool) -> Result<(), String> {
    std::fs::create_dir_all(folder).map_err(|e| format!("{}: {e}", folder.display()))?;
    let folder = std::path::absolute(folder).map_err(|e| e.to_string())?;
    if kept_in_git(&folder) {
        return Err("that folder is inside a git repository: choose one that is not".into());
    }
    let (secret, public) = (
        folder.join(format!("{name}.secret")),
        folder.join(format!("{name}.pub")),
    );
    if secret.exists() || public.exists() {
        return Err(format!("{} is there already", secret.display()));
    }
    if !open {
        eprintln!("a password for {name}:");
    }
    let mut asked = minisign();
    asked.arg("-G").args(open.then_some("-W"));
    asked.arg("-p").arg(&public).arg("-s").arg(&secret);
    run(asked, None)?;
    public_of(&folder, name).map(drop)
}

pub fn public_of(folder: &Path, name: &str) -> Result<Key, String> {
    let at = folder.join(format!("{name}.pub"));
    let said = std::fs::read_to_string(&at).map_err(|e| format!("{}: {e}", at.display()))?;
    let key = Key::new(said.lines().nth(1).unwrap_or_default().trim());
    if key.print().is_none() {
        return Err(format!("{} is no SLH-DSA key", at.display()));
    }
    Ok(key)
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
