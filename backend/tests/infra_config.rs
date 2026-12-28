use std::collections::HashMap;
use std::path::{Path, PathBuf};

use trip_planner_backend::config::{
    AppConfig, DEFAULT_DATABASE_URL, DEFAULT_HOST, DEFAULT_OSRM_BASE_URL, DEFAULT_PHOTON_BASE_URL,
    DEFAULT_PORT, DEFAULT_RUST_LOG, DEFAULT_VALHALLA_BASE_URL,
};

fn repo_root() -> &'static Path {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .expect("backend crate must live inside repo root")
}

fn read_repo_file(rel: &str) -> String {
    let path = repo_root().join(rel);
    std::fs::read_to_string(&path)
        .unwrap_or_else(|e| panic!("failed to read {}: {e}", path.display()))
}

#[test]
fn dockerfile_defines_multistage_build_defaults_and_healthcheck() {
    let df = read_repo_file("Dockerfile");
    for required in [
        "FROM node:22-alpine AS frontend-builder",
        "npm ci",
        "npm run build",
        "FROM lukemathwalker/cargo-chef:latest-rust-1-bookworm AS chef",
        "cargo chef prepare",
        "cargo chef cook --release --locked",
        "cargo build --release --locked --bin trip-planner-backend",
        "FROM debian:bookworm-slim AS runtime",
        "ca-certificates",
        "curl",
        "HOST=0.0.0.0",
        "PORT=19094",
        "DATABASE_URL=sqlite:///data/trip_planner.db",
        "STATIC_DIR=/app/static",
        "RUST_LOG=info",
        "EXPOSE 19094",
        "VOLUME [\"/data\"]",
        "HEALTHCHECK",
        "/api/v1/health",
        "CMD [\"/usr/local/bin/trip-planner\"]",
    ] {
        assert!(df.contains(required), "Dockerfile missing {required:?}");
    }
}

#[test]
fn dockerignore_anchors_root_paths() {
    let ignore = read_repo_file(".dockerignore");
    let lines: Vec<&str> = ignore.lines().map(str::trim).collect();
    for required in [
        "/.git",
        "/.agents",
        "/data",
        "/docs",
        "/backend/target",
        "/frontend/node_modules",
        "/frontend/dist",
        "**/.env",
        "**/.env.*",
    ] {
        assert!(
            lines.contains(&required),
            ".dockerignore missing anchored pattern {required:?}"
        );
    }
    assert!(
        !lines.contains(&"data"),
        ".dockerignore must anchor /data instead of bare data"
    );
}

#[test]
fn env_example_and_compose_align_with_app_config() {
    let env_raw = read_repo_file(".env.example");
    let mut vars = HashMap::new();
    for line in env_raw.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let (k, v) = trimmed
            .split_once('=')
            .unwrap_or_else(|| panic!("invalid .env.example line: {trimmed}"));
        vars.insert(k.trim().to_owned(), v.trim().to_owned());
    }

    for key in [
        "HOST",
        "PORT",
        "DATABASE_URL",
        "STATIC_DIR",
        "PHOTON_BASE_URL",
        "VALHALLA_BASE_URL",
        "OSRM_BASE_URL",
        "RUST_LOG",
    ] {
        assert!(vars.contains_key(key), ".env.example missing {key}");
    }

    let cfg = AppConfig::from_lookup(|key| Ok(vars.get(key).cloned()))
        .expect(".env.example values must parse cleanly in AppConfig");
    assert_eq!(cfg.host, DEFAULT_HOST);
    assert_eq!(cfg.port, DEFAULT_PORT);
    assert_eq!(cfg.database_url, DEFAULT_DATABASE_URL);
    assert_eq!(cfg.static_dir, Some(PathBuf::from("/app/static")));
    assert_eq!(cfg.photon_base_url, DEFAULT_PHOTON_BASE_URL);
    assert_eq!(cfg.valhalla_base_url, DEFAULT_VALHALLA_BASE_URL);
    assert_eq!(cfg.osrm_base_url, DEFAULT_OSRM_BASE_URL);
    assert_eq!(cfg.rust_log, DEFAULT_RUST_LOG);

    let compose = read_repo_file("docker-compose.yml");
    for required in [
        "build: .",
        "image: vlad2000andrei/trip-planner:latest",
        "19094:19094",
        "./data:/data",
        "PORT=19094",
        "DATABASE_URL=sqlite:///data/trip_planner.db",
        "STATIC_DIR=/app/static",
    ] {
        assert!(
            compose.contains(required),
            "docker-compose.yml missing {required:?}"
        );
    }
}

#[test]
fn deploy_run_sh_matches_pi_conventions() {
    let script = read_repo_file("deploy/run.sh");
    assert!(
        !script.contains('\r'),
        "deploy/run.sh must use LF line endings (no CR)"
    );
    for required in [
        "#!/usr/bin/env bash",
        "set -euo pipefail",
        "docker pull vlad2000andrei/trip-planner:latest",
        "docker rm -f trip-planner",
        "--name trip-planner",
        "--label \"wud.watch=true\"",
        "--label \"wud.watch.digest=true\"",
        "--network host",
        "--restart always",
        "--env-file .env",
        ":/data",
        "vlad2000andrei/trip-planner:latest",
        "sudo tailscale serve -bg --https=18083 localhost:19094",
    ] {
        assert!(
            script.contains(required),
            "deploy/run.sh missing {required:?}"
        );
    }

    let pull_idx = script
        .find("docker pull vlad2000andrei/trip-planner:latest")
        .unwrap();
    let rm_idx = script.find("docker rm -f trip-planner").unwrap();
    assert!(
        pull_idx < rm_idx,
        "deploy/run.sh must pull new image before removing existing container"
    );

    let gitattributes = read_repo_file(".gitattributes");
    assert!(
        gitattributes.contains("*.sh text eol=lf"),
        ".gitattributes must enforce LF line endings for shell scripts"
    );
}
