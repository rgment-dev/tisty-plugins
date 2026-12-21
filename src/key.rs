use std::path::Path;

use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use jiff::Timestamp;
use tisty_share_proto::identity::{Certificate, Root, ShareKey};
use zeroize::Zeroizing;

pub const KEY: &str = "TISTY_DIRECTORY_KEY";
pub const CERTIFICATE: &str = "TISTY_DIRECTORY_CERTIFICATE";
const ROOT_SEED: &str = "root.seed";

/// What signs here: a key the directory's root vouches for. The root itself never comes near this repository.
pub struct Signer {
    pub key: ShareKey,
    pub certificate: Certificate,
}

impl Signer {
    pub fn read(seed: &str, certificate: &str) -> Result<Self, String> {
        let key = ShareKey::from_bytes(&*seed_of(seed)?);
        let certificate: Certificate = serde_json::from_str(certificate.trim())
            .map_err(|_| format!("{CERTIFICATE} is not a certificate"))?;
        let vouched = certificate
            .vouches()
            .map_err(|_| format!("{CERTIFICATE} does not hold"))?;
        if vouched.share != key.public() {
            return Err(format!("{CERTIFICATE} vouches for another key than {KEY}"));
        }
        Ok(Self { key, certificate })
    }

    pub fn from_env() -> Result<Self, String> {
        let said = |name: &str| std::env::var(name).map_err(|_| format!("{name} is not set"));
        Self::read(&Zeroizing::new(said(KEY)?), &said(CERTIFICATE)?)
    }

    pub fn root(&self) -> &str {
        &self.certificate.root
    }
}

// Never repeats what it was given: it may be the secret.
fn seed_of(said: &str) -> Result<Zeroizing<[u8; 32]>, String> {
    let bytes = Zeroizing::new(
        URL_SAFE_NO_PAD
            .decode(said.trim())
            .map_err(|_| "the seed is not base64url".to_owned())?,
    );
    <[u8; 32]>::try_from(bytes.as_slice())
        .map(Zeroizing::new)
        .map_err(|_| "the seed is not 32 bytes".to_owned())
}

fn kept_in_git(folder: &Path) -> bool {
    folder.ancestors().any(|one| one.join(".git").exists())
}

/// Leaves a signing key in `folder`, certified by the root there, which is made the first time. Gives the root's name.
pub fn made(folder: &Path, since: Timestamp) -> Result<String, String> {
    std::fs::create_dir_all(folder).map_err(|e| format!("{}: {e}", folder.display()))?;
    let folder = std::path::absolute(folder).map_err(|e| e.to_string())?;
    if kept_in_git(&folder) {
        return Err("that folder is inside a git repository: choose one that is not".into());
    }
    let minted = || ShareKey::minted().ok_or("this system gave no randomness".to_owned());
    let seed = folder.join(ROOT_SEED);
    if !seed.exists() {
        written(&seed, &URL_SAFE_NO_PAD.encode(*minted()?.to_bytes()))?;
    }
    let kept = Zeroizing::new(std::fs::read_to_string(&seed).map_err(|e| e.to_string())?);
    let root = Root::from_bytes(&*seed_of(&kept)?);
    let key = minted()?;
    let certificate = root.certify(&key.public(), since);
    let certificate = serde_json::to_string(&certificate).map_err(|e| e.to_string())?;
    written(
        &folder.join(format!("{KEY}.txt")),
        &URL_SAFE_NO_PAD.encode(*key.to_bytes()),
    )?;
    written(&folder.join(format!("{CERTIFICATE}.txt")), &certificate)?;
    Ok(root.person().shown())
}

fn written(path: &Path, said: &str) -> Result<(), String> {
    let mut open = std::fs::OpenOptions::new();
    open.write(true).create(true).truncate(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut open, 0o600);
    open.open(path)
        .and_then(|mut file| std::io::Write::write_all(&mut file, said.as_bytes()))
        .map_err(|e| format!("{}: {e}", path.display()))
}
