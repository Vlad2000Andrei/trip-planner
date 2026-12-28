use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::PathBuf;

use thiserror::Error;

pub const DEFAULT_HOST: IpAddr = IpAddr::V4(Ipv4Addr::UNSPECIFIED);
pub const DEFAULT_PORT: u16 = 19094;
pub const DEFAULT_DATABASE_URL: &str = "sqlite:///data/trip_planner.db";
pub const DEFAULT_PHOTON_BASE_URL: &str = "https://photon.komoot.io";
pub const DEFAULT_VALHALLA_BASE_URL: &str = "https://valhalla1.openstreetmap.de";
pub const DEFAULT_OSRM_BASE_URL: &str = "https://router.project-osrm.org";
pub const DEFAULT_RUST_LOG: &str = "info";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppConfig {
    pub host: IpAddr,
    pub port: u16,
    pub database_url: String,
    pub static_dir: Option<PathBuf>,
    pub photon_base_url: String,
    pub valhalla_base_url: String,
    pub osrm_base_url: String,
    pub rust_log: String,
}

#[derive(Debug, Error)]
pub enum ConfigError {
    #[error("environment variable {key} contains non-Unicode data")]
    NonUnicode { key: &'static str },
    #[error("invalid HOST value {value:?}")]
    InvalidHost { value: String },
    #[error("invalid PORT value {value:?}: must be an integer between 1 and 65535")]
    InvalidPort { value: String },
    #[error("invalid DATABASE_URL value {value:?}: {reason}")]
    InvalidDatabaseUrl { value: String, reason: String },
    #[error("invalid {key} value {value:?}: {reason}")]
    InvalidUrl {
        key: &'static str,
        value: String,
        reason: String,
    },
    #[error("invalid RUST_LOG filter {value:?}: {reason}")]
    InvalidLogFilter { value: String, reason: String },
}

impl AppConfig {
    pub fn from_env() -> Result<Self, ConfigError> {
        Self::from_lookup(|key| match std::env::var(key) {
            Ok(v) => Ok(Some(v)),
            Err(std::env::VarError::NotPresent) => Ok(None),
            Err(std::env::VarError::NotUnicode(_)) => Err(ConfigError::NonUnicode { key }),
        })
    }

    pub fn from_lookup<F>(lookup: F) -> Result<Self, ConfigError>
    where
        F: Fn(&'static str) -> Result<Option<String>, ConfigError>,
    {
        let host = match lookup("HOST")? {
            None => DEFAULT_HOST,
            Some(raw) => raw
                .trim()
                .parse()
                .map_err(|_| ConfigError::InvalidHost { value: raw })?,
        };
        let port = match lookup("PORT")? {
            None => DEFAULT_PORT,
            Some(raw) => match raw.trim().parse::<u16>() {
                Ok(p) if p > 0 => p,
                _ => return Err(ConfigError::InvalidPort { value: raw }),
            },
        };
        let database_url = match lookup("DATABASE_URL")? {
            None => DEFAULT_DATABASE_URL.to_owned(),
            Some(raw) => {
                let trimmed = raw.trim().to_owned();
                crate::db::build_connect_options(&trimmed).map_err(|e| {
                    ConfigError::InvalidDatabaseUrl {
                        value: raw,
                        reason: e.to_string(),
                    }
                })?;
                trimmed
            }
        };
        let static_dir = lookup("STATIC_DIR")?
            .map(|r| r.trim().to_owned())
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);
        let photon_base_url = parse_base_url(&lookup, "PHOTON_BASE_URL", DEFAULT_PHOTON_BASE_URL)?;
        let valhalla_base_url =
            parse_base_url(&lookup, "VALHALLA_BASE_URL", DEFAULT_VALHALLA_BASE_URL)?;
        let osrm_base_url = parse_base_url(&lookup, "OSRM_BASE_URL", DEFAULT_OSRM_BASE_URL)?;
        let rust_log = match lookup("RUST_LOG")? {
            Some(raw) if !raw.trim().is_empty() => {
                let trimmed = raw.trim().to_owned();
                tracing_subscriber::EnvFilter::try_new(&trimmed).map_err(|e| {
                    ConfigError::InvalidLogFilter {
                        value: raw,
                        reason: e.to_string(),
                    }
                })?;
                trimmed
            }
            _ => DEFAULT_RUST_LOG.to_owned(),
        };
        Ok(Self {
            host,
            port,
            database_url,
            static_dir,
            photon_base_url,
            valhalla_base_url,
            osrm_base_url,
            rust_log,
        })
    }

    pub fn bind_addr(&self) -> SocketAddr {
        SocketAddr::new(self.host, self.port)
    }

    #[cfg(any(test, feature = "test-helpers"))]
    pub fn for_test(database_url: impl Into<String>, static_dir: Option<PathBuf>) -> Self {
        Self {
            host: DEFAULT_HOST,
            port: DEFAULT_PORT,
            database_url: database_url.into(),
            static_dir,
            photon_base_url: DEFAULT_PHOTON_BASE_URL.to_owned(),
            valhalla_base_url: DEFAULT_VALHALLA_BASE_URL.to_owned(),
            osrm_base_url: DEFAULT_OSRM_BASE_URL.to_owned(),
            rust_log: DEFAULT_RUST_LOG.to_owned(),
        }
    }
}

fn parse_base_url<F>(
    lookup: &F,
    key: &'static str,
    default: &'static str,
) -> Result<String, ConfigError>
where
    F: Fn(&'static str) -> Result<Option<String>, ConfigError>,
{
    let Some(raw) = lookup(key)? else {
        return Ok(default.to_owned());
    };
    let trimmed = raw.trim();
    let invalid = |reason: &str| ConfigError::InvalidUrl {
        key,
        value: raw.clone(),
        reason: reason.to_owned(),
    };
    let parsed = url::Url::parse(trimmed).map_err(|e| invalid(&e.to_string()))?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return Err(invalid("scheme must be http or https"));
    }
    if !parsed.has_host() {
        return Err(invalid("missing host"));
    }
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(invalid("embedded credentials are not allowed"));
    }
    Ok(trimmed.trim_end_matches('/').to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn lookup_from(
        pairs: &'static [(&'static str, &'static str)],
    ) -> impl Fn(&'static str) -> Result<Option<String>, ConfigError> {
        move |key| {
            Ok(pairs
                .iter()
                .find(|(k, _)| *k == key)
                .map(|(_, v)| (*v).to_owned()))
        }
    }

    #[test]
    fn from_lookup_applies_all_defaults() {
        let cfg = AppConfig::from_lookup(|_| Ok(None)).unwrap();
        assert_eq!(cfg.host, DEFAULT_HOST);
        assert_eq!(cfg.port, DEFAULT_PORT);
        assert_eq!(cfg.database_url, DEFAULT_DATABASE_URL);
        assert_eq!(cfg.static_dir, None);
        assert_eq!(cfg.photon_base_url, DEFAULT_PHOTON_BASE_URL);
        assert_eq!(cfg.valhalla_base_url, DEFAULT_VALHALLA_BASE_URL);
        assert_eq!(cfg.osrm_base_url, DEFAULT_OSRM_BASE_URL);
        assert_eq!(cfg.rust_log, DEFAULT_RUST_LOG);
        assert_eq!(cfg.bind_addr(), SocketAddr::from(([0, 0, 0, 0], 19094)));
    }

    #[test]
    fn from_lookup_accepts_overrides_and_normalizes_values() {
        let cfg = AppConfig::from_lookup(lookup_from(&[
            ("HOST", " 127.0.0.1 "),
            ("PORT", " 8080 "),
            ("DATABASE_URL", " sqlite://./tmp/app.db "),
            ("STATIC_DIR", " ./dist "),
            ("PHOTON_BASE_URL", "http://localhost:2322///"),
            ("VALHALLA_BASE_URL", "https://valhalla.local/api/"),
            ("OSRM_BASE_URL", "https://osrm.local/"),
            ("RUST_LOG", "debug,sqlx=warn"),
        ]))
        .unwrap();
        assert_eq!(cfg.host, IpAddr::V4(Ipv4Addr::LOCALHOST));
        assert_eq!(cfg.port, 8080);
        assert_eq!(cfg.database_url, "sqlite://./tmp/app.db");
        assert_eq!(cfg.static_dir, Some(PathBuf::from("./dist")));
        assert_eq!(cfg.photon_base_url, "http://localhost:2322");
        assert_eq!(cfg.valhalla_base_url, "https://valhalla.local/api");
        assert_eq!(cfg.osrm_base_url, "https://osrm.local");
        assert_eq!(cfg.rust_log, "debug,sqlx=warn");

        let ipv6 = AppConfig::from_lookup(lookup_from(&[
            ("HOST", "::1"),
            ("STATIC_DIR", "   "),
            ("RUST_LOG", ""),
        ]))
        .unwrap();
        assert_eq!(
            (ipv6.host, ipv6.static_dir, ipv6.rust_log.as_str()),
            ("::1".parse().unwrap(), None, DEFAULT_RUST_LOG)
        );
    }

    #[test]
    fn from_lookup_rejects_invalid_values() {
        let cases = [
            ("HOST", "", "host"),
            ("HOST", "localhost", "host"),
            ("PORT", "", "port"),
            ("PORT", "abc", "port"),
            ("PORT", "-1", "port"),
            ("PORT", "0", "port"),
            ("PORT", "70000", "port"),
            ("DATABASE_URL", "", "db"),
            ("DATABASE_URL", "postgres://localhost/db", "db"),
            ("DATABASE_URL", "sqlite://", "db"),
            ("PHOTON_BASE_URL", "ftp://photon.local", "url"),
            ("VALHALLA_BASE_URL", "not-a-url", "url"),
            ("OSRM_BASE_URL", "https://", "url"),
            ("PHOTON_BASE_URL", "https://user:pass@photon.local", "url"),
            ("OSRM_BASE_URL", "", "url"),
            ("RUST_LOG", "invalid[[filter", "log"),
        ];
        for (key, val, expected) in cases {
            let err =
                AppConfig::from_lookup(|k| Ok((k == key).then(|| val.to_owned()))).unwrap_err();
            let actual = match err {
                ConfigError::InvalidHost { .. } => "host",
                ConfigError::InvalidPort { .. } => "port",
                ConfigError::InvalidDatabaseUrl { .. } => "db",
                ConfigError::InvalidUrl { .. } => "url",
                ConfigError::InvalidLogFilter { .. } => "log",
                ConfigError::NonUnicode { .. } => "unicode",
            };
            assert_eq!(actual, expected, "{key}={val:?}: {err}");
        }
        let err = AppConfig::from_lookup(|k| {
            if k == "PORT" {
                Err(ConfigError::NonUnicode { key: "PORT" })
            } else {
                Ok(None)
            }
        })
        .unwrap_err();
        assert!(matches!(err, ConfigError::NonUnicode { key: "PORT" }));
    }
}
