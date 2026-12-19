# Module 5 — Drills

Seventeen drills in six levels. Each drill has an objective, tasks, **acceptance criteria** (how you prove you are done), hints, and a clean-up step. Full solutions are in `06-solutions.md` — try first, then compare.

| Level | Drills | Environment | Est. time | AWS cost |
|---|---|---|---|---|
| 1 Fundamentals | D1–D5 | LocalStack | 3–4 h | $0 |
| 2 DRY at scale | D6–D8 | LocalStack | 2–3 h | $0 |
| 3 Multi-account & stacks | D9–D11 | LocalStack (+k3d for D11) | 3–4 h | $0 |
| 4 Kubernetes | D12 | k3d | 1–2 h | $0 |
| 5 Real AWS | D13–D14 | Your AWS account | 2–3 h | < $1 |
| 6 Quality & delivery | D15–D17 | Local + GitHub + AWS | 4–6 h | < $1 |

**Starting point for every drill:** the foundation from Module 3 Part A and Example 1 (dev + prod orders units) in the single-account-per-profile layout, unless the drill says otherwise. Commit before each drill so you can `git diff` and `git stash` freely.

---

## Level 1 — Fundamentals

### D1. A unit without a root, then with one

**Objective:** understand exactly what includes save you.

**Tasks**

1. Create `live/localstack/dev/us-east-1/d1-queue/terragrunt.hcl` that deploys `modules//sqs-queue` (name `d1`) **without any `include`**. Put the `remote_state` (S3 in LocalStack, account 111111111111, key `drills/d1/terraform.tfstate`) and the `generate "provider"` block directly in the unit. Pass `env` yourself.
2. Apply it. Look inside `.terragrunt-cache` and find the generated `backend.tf` and `provider.tf`.
3. Refactor the unit to use `include "root"` and `include "target"` only. Keep the same state key so Terraform sees **no changes**.

**Acceptance criteria**

- After step 3, `terragrunt plan` prints `No changes.`
- The final unit file is ≤ 20 lines.
- You can explain in one sentence what `path_relative_to_include("target")` would have produced for this unit, and why you had to override the key.

**Hints:** a child can override a single key of the included `remote_state` only by redefining the whole block — or by temporarily moving state (Module 3, B15). Pick one and justify it.

**Clean-up:** `terragrunt destroy` in `d1-queue`, then delete the folder.

---

### D2. A second region

**Objective:** see how the hierarchy carries facts.

**Tasks**

1. Add `live/localstack/dev/eu-west-1/region.hcl` and deploy an `orders-queue` unit there.
2. Without opening the generated files, predict: (a) the state bucket, (b) the state key, (c) the region in `provider.tf`, (d) the backend region. Then check with `terragrunt render --format json`.

**Acceptance criteria**

- `aws sqs list-queues --profile ls-dev --region eu-west-1` shows `orders-dev`.
- Your four predictions are written in your notes with the actual values next to them.
- You can explain why `target.hcl` hard-codes the backend region instead of using `local.aws_region`.

**Clean-up:** destroy and delete `dev/eu-west-1`.

---

### D3. Debug a broken unit

**Objective:** practise reading Terragrunt errors and using `render`.

Create `live/localstack/dev/us-east-1/audit-reader/terragrunt.hcl` with **exactly** this content:

```hcl
include "root" {
  path = find_in_parent_folders("root.hcl")
}

include {
  path = find_in_parent_folders("targets.hcl")
}

terraform {
  source = "${get_repo_root()}/modules/iam-role"
}

locals {
  queue_arn = dependency.queue.outputs.queue_arn
}

dependency "queue" {
  config_path = "../orders-queue"
  mock_outputs = {
    queue_url = "https://example/mock"
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

inputs = {
  name       = "audit-reader"
  queue_arns = local.queue_arn
}
```

**Tasks:** make `terragrunt plan` succeed both **before** and **after** `orders-queue` is applied. Fix one error at a time and record each error message and its cause.

**Acceptance criteria**

- At least **five** distinct problems identified (one of them is a best-practice issue rather than an error).
- `terragrunt plan` succeeds with `orders-queue` destroyed (mocks) and with it applied (real outputs).

**Clean-up:** destroy `audit-reader`.

---

### D4. Dependencies and mock outputs

**Objective:** feel the difference between real outputs, mocks and missing mocks.

**Tasks**

1. Add a unit `orders-notifications` (an SQS queue named `orders-notifications`) in dev.
2. Make `orders-consumer-role` also get access to it.
3. Destroy the whole dev stack, then run `terragrunt run --all -- plan`. Note which values in the role's plan are mocks.
4. Remove `mock_outputs` from the new dependency and run the plan again. Record the error.
5. Restore the mocks, apply everything, and run the plan again. Explain why the mocks are no longer used.
6. Bonus: add a new output `dlq_url` to `modules/sqs-queue`, consume it in the role unit (as a tag or unused input), and make `plan` work **without re-applying the queue first**.

**Acceptance criteria**

- The consumer role policy's SQS statement lists two queue ARNs after apply.
- Notes contain the exact error from step 4 and your explanation for step 5.
- Bonus: you used `mock_outputs_merge_strategy_with_state`.

---

### D5. Orchestration and filters

**Objective:** become fluent with `run --all`, `find`, `list` and `--filter`.

Work from `live/localstack` with Example 1 applied in dev and prod. Write one command for each:

1. List all units as a tree with their dependencies.
2. Produce a PNG of the dependency graph.
3. List only the units under `prod`.
4. List every unit that reads `account.hcl`.
5. List `orders-bucket` (dev) and everything that depends on it.
6. Plan everything except IAM roles.
7. Destroy **only** the consumer roles, in both accounts, in one command.
8. Re-apply only what is missing, without touching the rest.
9. Run a plan of all units that writes a JSON run report, and print with `jq` the units whose result is not success.

**Acceptance criteria:** nine working commands in your notes, each with a one-line explanation; step 7 leaves buckets, queues and tables intact.

---

## Level 2 — DRY at scale

### D6. Shared component configuration (`_units` pattern)

**Objective:** remove duplication between dev and prod.

**Tasks**

1. Create `live/localstack/_units/` with one file per component (`orders-bucket.hcl`, `orders-queue.hcl`, `orders-table.hcl`, `orders-consumer-role.hcl`) that contains the `terraform` source, the dependencies and the default inputs.
2. Rewrite all eight unit files so that each contains only includes plus the inputs that differ.
3. Prove nothing changed.

**Acceptance criteria**

- `terragrunt run --all -- plan` in `live/localstack` reports **no changes** for all eight units.
- Total lines in the eight `terragrunt.hcl` files drop by at least 50 % (`wc -l`).
- `terragrunt find --filter 'reading=_units/orders-queue.hcl'` (or the full path) lists exactly the two queue units.

---

### D7. Rename without destroying

**Objective:** state follows folders — learn to move it.

**Tasks:** rename `prod/us-east-1/orders-table` to `prod/us-east-1/orders-ledger-table` (folder name only; the DynamoDB table keeps its name).

**Acceptance criteria**

- After the rename, `terragrunt plan` in the new folder shows `No changes.`
- The old key no longer exists in `s3://tg-lab-state-222222222222`.
- The consumer role in prod still plans with no changes (you updated its `config_path`).

---

### D8. Guard-rails: hooks, errors and feature flags

**Objective:** make prod safer and runs more resilient.

**Tasks**

1. In `root.hcl`, add a hook that **blocks `apply` and `destroy` in prod** unless the run has `--feature allow_prod_apply=true`.
2. Add a feature flag `with_table` (default `true`) and an `exclude` so that `--feature with_table=false` removes the table units **and only them** from runs.
3. Add an `errors` retry rule for the message `connection refused` (LocalStack restarting) with 5 attempts, 3 seconds apart. Test it by restarting LocalStack in another terminal during a plan.

**Acceptance criteria**

- `terragrunt run --all -- apply` in `prod` fails before Terraform runs, with your message.
- The same command with `--feature allow_prod_apply=true` proceeds.
- `terragrunt run --all --feature with_table=false -- plan` does not list the table units, and the role units still plan (their table dependency uses mocks or state).
- The log shows a retry during the LocalStack restart.

---

## Level 3 — Multi-account and stacks

### D9. Hub-and-spoke with state migration

**Objective:** adopt Example 2 **without destroying** the workloads.

**Tasks**

1. Start from Example 1 applied (state in per-account buckets).
2. Apply Example 2's file changes (accounts, `_bootstrap`, hub `target.hcl`).
3. Create the tooling state bucket and the deployer roles.
4. Migrate every workload unit's state from its account bucket to the tooling bucket.

**Acceptance criteria**

- `terragrunt run --all --filter '!./*/_bootstrap/**' -- plan` shows **no resource changes** in dev and prod.
- `aws s3 ls s3://tg-lab-state-333333333333 --recursive --profile ls-tooling` lists all workload states under their account-ID prefixes.
- The generated provider of a workload unit contains `assume_role`.
- You explain why `terragrunt backend migrate` was not the right tool here.

---

### D10. Grow the service catalog

**Objective:** use explicit stacks for scale.

Starting from Example 5:

**Tasks**

1. Replace the two `stack` blocks in `services/terragrunt.stack.hcl` with **one** `stack` block using `expansion { for_each = ... }` over `payments`, `invoices`, `shipments`; `payments` stays critical.
2. Add an **optional** bucket to the service stack template: a `unit "bucket"` that is generated only when `values.with_bucket` is true. Enable it for `shipments` only.

**Acceptance criteria**

- After step 1, the plan shows **no changes** for payments and invoices, and creations for shipments only.
- After step 2, only `shipments` has a bucket (`aws s3 ls --profile ls-dev | grep shipments`).
- `terragrunt stack output` shows the new keyed structure, and you can read the shipments queue URL with a single command.

---

### D11. Depend on a whole stack

**Objective:** consume an explicit stack's outputs from another unit — across targets.

**Tasks:** in `live/k3d/lab/`, create a unit `services-config` that writes a ConfigMap `services` in namespace `podinfo` with one key per service (`PAYMENTS_QUEUE_URL`, `INVOICES_QUEUE_URL`, `SHIPMENTS_QUEUE_URL`) taken from the LocalStack services stack (D10).

**Acceptance criteria**

- `kubectl -n podinfo get cm services -o yaml` shows three real LocalStack queue URLs.
- `terragrunt plan` in `services-config` works even after `terragrunt stack clean` in the services directory (explain what you had to do or why it works).

---

## Level 4 — Kubernetes

### D12. App platform on k3d with an explicit stack

**Objective:** apply the stack pattern outside AWS.

**Tasks**

1. Create catalog units `k8s-namespace` and `podinfo` and a stack template `k8s-app` (namespace + release, the release depending on the namespace).
2. In `live/k3d/lab/apps/terragrunt.stack.hcl`, instantiate the template for `frontend` (2 replicas, message "front") and `backend` (1 replica, message "back") with one `expansion`. Each gets its own namespace and Ingress host `<app>.localtest.me`.
3. Stretch: configure the frontend's podinfo to call the backend. Discover the right chart value yourself with `helm show values podinfo/podinfo`.

**Acceptance criteria**

- `curl -s http://frontend.localtest.me:8080 | jq -r .message` → `front`; same for backend → `back`.
- `kubectl get deploy -A | grep podinfo` shows 2 and 1 ready replicas.
- Adding a third app is one map entry.

---

## Level 5 — Real AWS (your account; destroy at the end!)

> **AWS required:** needs a real AWS account (profile `tg-lab`). Skip it while your account isn't ready and come back later. This applies to D13 and D14.

### D13. VPC, web servers and safe destroys

**Objective:** practise real-cloud orchestration with cost control.

**Tasks**

1. Deploy Example 4.
2. Add a second web server unit `web-b` in the **second** public subnet with its own name.
3. Protect the VPC with `prevent_destroy` and observe what `terragrunt run --all -- destroy` does.
4. Use a graph filter to plan "the VPC and everything that depends on it".
5. Enable the NAT gateway via the feature flag, apply, record the hourly price from the AWS pricing page, then disable it again.
6. Remove the protection and destroy everything.

**Acceptance criteria**

- Both URLs respond with the nginx page.
- Notes show the behaviour of `prevent_destroy` during `run --all destroy` (which units were destroyed, which failed, and in what order).
- After step 6: no instances, no NAT gateways, no Elastic IPs, no VPC named `tg-lab-*` (`aws ec2 describe-vpcs --filters Name=tag:Name,Values=tg-lab-*`).
- Total cost for the drill < $0.50.

---

### D14. Three ways to assume a role

**Objective:** use each role-assumption mechanism and prove which identity Terraform used.

**Tasks**

1. Create a deployer role in your sandbox account with the `iam-role` module (trust your account's root principal, `allow_all = true`, no service trust).
2. Create a cost-free module `modules/whoami` (only `data "aws_caller_identity"` and an `arn` output), using the same file layout as the other modules (`versions.tf`, `variables.tf`, `main.tf`, `outputs.tf`, `README.md`), and a unit `live/aws/sandbox/global/whoami`.
3. Apply `whoami` three times, each time with a different mechanism: (a) `assume_role` in the generated provider via `TG_LAB_DEPLOY_ROLE_ARN`, (b) the `iam_role` attribute, (c) `--auth-provider-cmd` with your own script.

**Acceptance criteria**

- For each mechanism, `terragrunt output arn` shows an `assumed-role/tg-deployer-sandbox/...` ARN, with a session name that identifies the mechanism.
- You can explain which mechanism also affects HCL functions such as `get_aws_account_id()` and why.

---

## Level 6 — Quality and delivery

### D15. Tests, lint and policy

**Tasks**

1. Write `modules/sqs-queue/tests/queue.tftest.hcl` with a mocked provider that asserts: queue name `<name>-<env>`, DLQ name `<name>-<env>-dlq`, and `maxReceiveCount` in the redrive policy equals the variable.
2. Add a `validation` block to `max_receive_count` (1–10) in `variables.tf` and a test that expects the validation to fail for 0.
3. Run tflint through the hook on the dev stack and fix every error.
4. Run Checkov on the dev JSON plans; for every finding either fix the module or add a justified skip.

**Acceptance criteria**

- `terraform test` passes with ≥ 4 runs, including one `expect_failures`.
- `terragrunt run --all --feature lint=true -- plan` passes.
- The Checkov loop from Example 6c exits 0 without `--soft-fail`.

---

### D16. Pipeline

> **AWS required:** needs a real AWS account (profile `tg-lab`). Skip it while your account isn't ready and come back later. It builds on Example 7.

**Tasks:** implement Example 7 in your GitHub repository, then:

1. Open a PR that changes only `live/aws/sandbox/us-east-1/web/terragrunt.hcl` — confirm only that unit is planned.
2. Open a PR that changes `modules/web-server` — confirm all sandbox units are planned.
3. Merge — confirm the apply job waits for the `sandbox` environment (if your plan supports reviewers) and applies.
4. Break something on purpose (e.g. an invalid instance type) and find the failure in the run report artifact.

**Acceptance criteria:** links or screenshots of the four runs; no AWS keys in repository secrets; `terragrunt run --all -- destroy` executed at the end.

---

### D17. Capstone — integration tests in CI with LocalStack

**Objective:** run the LocalStack integration test (Example 6d) in GitHub Actions on every PR.

**Tasks**

1. Add `LOCALSTACK_AUTH_TOKEN` as a repository secret (Hobby plan: personal, non-commercial use only).
2. Add a job that starts LocalStack, creates the `ls-*` AWS profiles on the runner, runs `scripts/it-orders.sh`, and always destroys.
3. Make the PR fail if the script fails.

**Acceptance criteria**

- A green PR run showing `PASS`.
- A red run after you deliberately break the queue module (e.g. wrong output name).
- The job takes < 10 minutes and leaves nothing behind (it runs on an ephemeral runner, but your script must still destroy).

---

## Self-check questions (after all drills)

1. Why can't a `dependency` output be used in `locals`?
2. What happens to state when you rename a unit folder, and how do you prevent damage?
3. Which flag creates missing state buckets, and why is it not the default in 1.x?
4. When is `dependencies {}` preferable to `dependency {}`?
5. What does `run --all apply` add to every Terraform call, and why?
6. How does `--filter '[main...HEAD]'` decide which units to run, and what can it miss?
7. What is generated by `terragrunt stack generate`, and where?
8. How do `values` differ from `inputs`?
9. Why should mocks not be allowed for `apply`?
10. Why is the OIDC apply role's trust condition based on `environment:` rather than `ref:`?
