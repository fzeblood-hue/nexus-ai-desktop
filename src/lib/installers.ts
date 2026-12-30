/**
 * Desktop builds served by the site itself through /api/downloads/[file].
 *
 * The .exe files are stored in `installer-parts/` as numbered chunks (each
 * under GitHub's 100 MB file cap) and streamed back as one uninterrupted
 * download. `parts` is the number of `installer-parts/<name>.partN` files.
 * `sizeBytes` is the exact byte length of the concatenated chunks.
 */
export interface InstallerArtifact {
  name: string;
  kind: "installer" | "portable";
  platform: string;
  sizeBytes: number;
  parts: number;
}

export const INSTALLER_VERSION = "1.0.2";

/** electron-updater generic feed manifest; served at /api/downloads/latest.yml. */
export const UPDATE_FEED_FILE = "latest.yml";

export const INSTALLER_ARTIFACTS: InstallerArtifact[] = [
  {
    name: "Nexus-AI-Desktop-Setup-1.0.2.exe",
    kind: "installer",
    platform: "Windows",
    sizeBytes: 122413516,
    parts: 2
  },
  {
    name: "Nexus-AI-Desktop-1.0.2.exe",
    kind: "portable",
    platform: "Windows",
    sizeBytes: 111168417,
    parts: 2
  }
];

export function findInstaller(name: string): InstallerArtifact | undefined {
  return INSTALLER_ARTIFACTS.find((a) => a.name === name);
}

export function installerDownloadPath(name: string): string {
  return `/api/downloads/${encodeURIComponent(name)}`;
}

export function installerPartNames(name: string, parts: number): string[] {
  return Array.from({ length: parts }, (_, i) => `${name}.part${i + 1}`);
}
