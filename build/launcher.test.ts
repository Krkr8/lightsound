import { describe, it, expect } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, chmodSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const launcher = readFileSync(join(__dirname, "lightsound.sh"), "utf8");
const INSTALLED = "/opt/LightSound/lightsound";

function run(args: string[], env: Record<string, string>): string[] {
  const dir = mkdtempSync(join(tmpdir(), "ls-launcher-"));
  const fake = join(dir, "fake-binary");
  writeFileSync(fake, '#!/bin/sh\necho "CD=${CHROME_DESKTOP-unset}"\nfor a in "$@"; do echo "ARG=$a"; done\n');
  chmodSync(fake, 0o755);
  const script = join(dir, "lightsound");
  writeFileSync(script, launcher.replace(INSTALLED, fake));
  chmodSync(script, 0o755);
  const out = execFileSync(script, args, { env: { PATH: process.env.PATH ?? "", ...env }, encoding: "utf8" });
  return out.trim().split("\n");
}

describe("launcher", () => {
  it("targets the installed binary and is a plain sh script", () => {
    expect(launcher.startsWith("#!/bin/sh\n")).toBe(true);
    expect(launcher).toContain(`exec "${INSTALLED}" "$@"`);
    expect(launcher).not.toMatch(/--no-sandbox|--no-zygote/);
  });

  it("unsets CHROME_DESKTOP before exec", () => {
    expect(run([], { CHROME_DESKTOP: "foo.desktop" })[0]).toBe("CD=unset");
  });

  it("passes arguments through unchanged", () => {
    const lines = run(["--flag", "a b", "c"], {});
    expect(lines.slice(1)).toEqual(["ARG=--flag", "ARG=a b", "ARG=c"]);
  });
});

describe("packaging config", () => {
  const read = (f: string) => readFileSync(join(__dirname, f), "utf8");
  it("ships the launcher as /usr/bin/lightsound in both packages", () => {
    const cfg = read("../electron-builder.yml");
    expect(cfg.match(/build\/lightsound\.sh=\/usr\/bin\/lightsound/g)).toHaveLength(2);
  });
  it("points the .desktop Exec at the launcher and keeps the sandbox bit", () => {
    const s = read("after-install.sh");
    expect(s).toContain("Exec=lightsound %U");
    expect(s).toContain("chmod 4755 /opt/LightSound/chrome-sandbox");
  });
  it("after-remove never deletes the launcher", () => {
    expect(read("after-remove.sh")).not.toMatch(/\brm\b/);
  });
  it("desktopName, desktop file name and WM class are consistent", () => {
    const pkg = JSON.parse(read("../package.json"));
    expect(pkg.desktopName).toBe("lightsound.desktop");
    expect(read("../electron-builder.yml")).toContain("syncDesktopName: true");
  });
});

describe("package.json guard", () => {
  const pkg = JSON.parse(readFileSync(join(__dirname, "../package.json"), "utf8"));
  it("keeps the scripts the build and CI rely on", () => {
    for (const k of ["test", "check", "build", "dist", "postinstall"]) expect(pkg.scripts?.[k], k).toBeTruthy();
  });
  it("pins the castLabs electron build", () => {
    expect(pkg.devDependencies?.electron).toBe("github:castlabs/electron-releases#v45.2.1+wvcus");
  });
});
