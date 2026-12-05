import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

test('npm, Cargo, and Tauri keep all six release versions equal without leading zeros', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  const npmLock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
  const tauri = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
  const cargoPackage = readFileSync('src-tauri/Cargo.toml', 'utf8')
    .split(/(?=^\[)/m)
    .find(section => /^\[package\][ \t]*\r?\n/.test(section));
  const cargoLockPackage = readFileSync('src-tauri/Cargo.lock', 'utf8')
    .split(/^\[\[package\]\][ \t]*\r?$/m)
    .slice(1)
    .find(block => /^name[ \t]*=[ \t]*"mjp"[ \t]*\r?$/m.test(block));
  const tomlVersion = section => section?.match(/^version[ \t]*=[ \t]*"([^"\r\n]*)"[ \t]*\r?$/m)?.[1];
  const versions = {
    'package.json version': pkg.version,
    'package-lock.json version': npmLock.version,
    'package-lock.json root package version': npmLock.packages?.['']?.version,
    'Cargo.toml package version': tomlVersion(cargoPackage),
    'Cargo.lock mjp version': tomlVersion(cargoLockPackage),
    'tauri.conf.json version': tauri.version,
  };

  for (const [source, version] of Object.entries(versions)) {
    assert.equal(typeof version, 'string', `${source} must exist and be a string`);
    assert.match(version, /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/, source);
    assert.equal(version, pkg.version, `${source} must match package.json`);
  }
});
