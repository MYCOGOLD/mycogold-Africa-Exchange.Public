# Main branch protection checklist

Configure this in **GitHub → Settings → Rules → Rulesets** for the `main` branch.
This checklist is operational guidance; repository rules are not changed by this file.

- [ ] Require a pull request before merging; prohibit direct pushes and force pushes.
- [ ] Require at least one approval from someone other than the author.
- [ ] Dismiss stale approvals when new commits are pushed.
- [ ] Require approval of the most recent reviewable push.
- [ ] Require these checks before merging:
  - [ ] `Typecheck, tests, safety and production build`
  - [ ] `Analyze javascript-typescript` (CodeQL)
  - [ ] `Trivy filesystem scan`
- [ ] Require branches to be up to date before merging.
- [ ] Block force pushes and branch deletion.
- [ ] Restrict bypass permissions to a documented emergency-maintainer group.
- [ ] Enable secret scanning and push protection where available.
- [ ] Verify the ruleset is active for `main` and test it with a non-admin account.

Revisit this checklist whenever a required workflow's name changes.
