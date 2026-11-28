// The VM installs by cloning a git repo, so it gets a one-commit copy of the working tree: only what the repo's
// .gitignore lets through, uncommitted changes included. This never touches the project's own history.
import { join } from "node:path";
import { execa } from "execa";

export async function snapshot(repo: string, work: string, signal: AbortSignal): Promise<{ sha: string; files: number }> {
  const tree = join(work, "tree");
  const dotfiles = join(work, "dotfiles");
  const options = { cancelSignal: signal };
  const excludes = [".git", "tests/results", "node_modules"].flatMap((path) => ["--exclude", path]);
  await execa("rsync", ["-a", ...excludes, `${repo}/`, `${tree}/`], options);
  const git = (cwd: string, args: string[]) => execa("git", args, { ...options, cwd });
  await git(tree, ["init", "-q", "-b", "main"]);
  await git(tree, ["add", "-A"]);
  const author = ["-c", "user.name=test", "-c", "user.email=test@localhost", "-c", "commit.gpgsign=false"];
  await git(tree, [...author, "commit", "-q", "-m", "test snapshot"]);
  await git(work, ["clone", "-q", tree, dotfiles]); // a clean checkout: committed files only
  const sha = (await git(dotfiles, ["rev-parse", "--short", "HEAD"])).stdout.trim();
  const files = (await git(dotfiles, ["ls-files"])).stdout.split("\n").filter(Boolean).length;
  return { sha, files };
}
