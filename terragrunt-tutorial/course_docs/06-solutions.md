# Module 6 — Drill Solutions

Reference solutions for the drills in `05-drills.md`. Other correct solutions exist; compare reasoning, not just code. Paths are relative to the repository root unless stated otherwise.

> Some outputs (error texts, report field names, Checkov IDs, chart value names) vary slightly between tool versions. Where that matters, the solution says how to confirm on your machine.

---

## D1. A unit without a root, then with one

**Step 1 — self-contained unit** `live/localstack/dev/us-east-1/d1-queue/terragrunt.hcl`

```hcl
remote_state {
  backend = "s3"
  generate = {
    path      = "backend.tf"
    if_exists = "overwrite_terragrunt"
  }
  config = {
    bucket                      = "tg-lab-state-111111111111"
    key                         = "drills/d1/terraform.tfstate"
    region                      = "us-east-1"
    profile                     = "ls-dev"
    encrypt                     = true
    use_lockfile                = true
    endpoints                   = { s3 = "http://localhost:4566", sts = "http://localhost:4566" }
    use_path_style              = true
    skip_credentials_validation = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
  }
}

generate "provider" {
  path      = "provider.tf"
  if_exists = "overwrite_terragrunt"
  contents  = <<-EOF
    provider "aws" {
      region                      = "us-east-1"
      profile                     = "ls-dev"
      skip_credentials_validation = true
      skip_metadata_api_check     = true
      endpoints {
        sqs = "http://localhost:4566"
        sts = "http://localhost:4566"
      }
    }
  EOF
}

terraform {
  source = "${get_repo_root()}/modules//sqs-queue"
}

inputs = {
  name = "d1"
  env  = "dev"
}
```

```bash
cd live/localstack/dev/us-east-1/d1-queue
terragrunt apply
find .terragrunt-cache -name 'backend.tf' -o -name 'provider.tf' | xargs -I{} sh -c 'echo "== {}"; cat {}'
```

**Step 3 — refactored unit (14 lines)**

```hcl
include "root" {
  path = find_in_parent_folders("root.hcl")
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source = "${get_repo_root()}/modules//sqs-queue"
}

inputs = {
  name = "d1"
}
```

`path_relative_to_include("target")` evaluates to `dev/us-east-1/d1-queue` (the unit's path relative to `live/localstack/target.hcl`), so the new key would be `dev/us-east-1/d1-queue/terraform.tfstate` — a different object, i.e. an empty state, and Terraform would want to create the queue again.

Chosen approach: **move the state object** (the cleanest way to keep the unit minimal):

```bash
aws s3 mv s3://tg-lab-state-111111111111/drills/d1/terraform.tfstate \
          s3://tg-lab-state-111111111111/dev/us-east-1/d1-queue/terraform.tfstate --profile ls-dev
rm -rf .terragrunt-cache          # forget the old backend configuration
terragrunt plan                   # No changes.
```

Alternative: redefine `remote_state` in the unit (a child block replaces the included one under the default shallow merge) — it works, but brings back the boilerplate you wanted to remove.

---

## D2. A second region

```bash
mkdir -p live/localstack/dev/eu-west-1
cat > live/localstack/dev/eu-west-1/region.hcl <<'EOF'
locals {
  aws_region = "eu-west-1"
}
EOF
cp -R live/localstack/dev/us-east-1/orders-queue live/localstack/dev/eu-west-1/
cd live/localstack/dev/eu-west-1/orders-queue
terragrunt render --format json | jq '{key: .remote_state.config.key, bucket: .remote_state.config.bucket, backend_region: .remote_state.config.region}'
terragrunt render --format json | jq -r '.generate.provider.contents' | grep region
terragrunt apply
aws sqs list-queues --profile ls-dev --region eu-west-1
```

| Prediction | Value |
|---|---|
| State bucket | `tg-lab-state-111111111111` |
| State key | `dev/eu-west-1/orders-queue/terraform.tfstate` |
| Provider region | `eu-west-1` (nearest `region.hcl`) |
| Backend region | `us-east-1` |

**Why the backend region is fixed:** the state bucket exists once, in one region. If the backend used the unit's region, units in `eu-west-1` would look for the bucket in the wrong region (on real AWS: a redirect/permanent-move error, and `--backend-bootstrap` would try to create a second bucket with a name that is already taken globally).

---

## D3. Debug a broken unit

| # | Symptom (typical) | Cause | Fix |
|---|---|---|---|
| 1 | `Couldn't find a targets.hcl in any of the parent folders` | wrong file name | `targets.hcl` → `target.hcl` |
| 2 | Deprecation warning for a bare include; and `path_relative_to_include("target")` in `target.hcl` cannot resolve | the include has no label, but `target.hcl` refers to the label `target` | `include "target" { ... }` |
| 3 | `Unknown variable; There is no variable named "dependency"` | `locals` are evaluated **before** `dependency` blocks | remove the local; use the dependency in `inputs` |
| 4 | (queue not applied) `Unsupported attribute; This object does not have an attribute named "queue_arn"` | mock outputs have the wrong key | mock `queue_arn`, not `queue_url` |
| 5 | Terraform: `Invalid value for input variable … list of string required` | `queue_arns` is `list(string)` but receives a string | wrap in `[...]` |
| 6 | (no error) | `modules/iam-role` without `//` copies only that folder; works for standalone modules but is inconsistent with the repository convention and breaks relative references between modules | `modules//iam-role` |

Fixed file:

```hcl
include "root" {
  path = find_in_parent_folders("root.hcl")
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source = "${get_repo_root()}/modules//iam-role"
}

dependency "queue" {
  config_path = "../orders-queue"
  mock_outputs = {
    queue_arn = "arn:aws:sqs:us-east-1:000000000000:mock-queue"
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

inputs = {
  name       = "audit-reader"
  queue_arns = [dependency.queue.outputs.queue_arn]
}
```

Bug 4 only appears while `orders-queue` is **not** applied — that is why the drill asks you to test both situations.

---

## D4. Dependencies and mock outputs

`live/localstack/dev/us-east-1/orders-notifications/terragrunt.hcl`

```hcl
include "root" {
  path = find_in_parent_folders("root.hcl")
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source = "${get_repo_root()}/modules//sqs-queue"
}

inputs = {
  name = "orders-notifications"
}
```

Additions to `orders-consumer-role/terragrunt.hcl`:

```hcl
dependency "notifications" {
  config_path = "../orders-notifications"
  mock_outputs = {
    queue_arn = "arn:aws:sqs:us-east-1:000000000000:mock-notifications"
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

inputs = {
  name        = "orders-consumer"
  bucket_arns = [dependency.bucket.outputs.bucket_arn]
  queue_arns  = [dependency.queue.outputs.queue_arn, dependency.notifications.outputs.queue_arn]
  table_arns  = [dependency.table.outputs.table_arn]
}
```

**Step 3:** on a destroyed stack, the role's plan shows `arn:aws:sqs:us-east-1:000000000000:mock-*` and `arn:aws:s3:::mock-bucket` in the policy — mock values.

**Step 4 error** (wording varies by version), essentially:

```text
…/orders-notifications/terragrunt.hcl is a dependency of …/orders-consumer-role/terragrunt.hcl
but detected no outputs. Either the target unit has not been applied yet, or the unit has no outputs.
If this is expected, set skip_outputs = true on the dependency block, or configure mock_outputs.
```

**Step 5 explanation:** after `apply`, each dependency has state with outputs. Mocks are used only when real outputs are *missing* (default strategy `no_merge`), so the plan now shows real ARNs.

**Bonus:** add the output to the module, then in the role:

```hcl
dependency "queue" {
  config_path = "../orders-queue"
  mock_outputs = {
    queue_arn = "arn:aws:sqs:us-east-1:000000000000:mock-queue"
    dlq_url   = "https://mock/dlq"
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
  mock_outputs_merge_strategy_with_state  = "shallow" # real outputs + mocks for keys not yet in state
}

inputs = {
  # ...
  orders_dlq_url = dependency.queue.outputs.dlq_url # unknown to the module → ignored by Terraform
}
```

`terragrunt plan` works before the queue is re-applied; after `terragrunt apply` in `orders-queue`, the real `dlq_url` replaces the mock.

---

## D5. Orchestration and filters

Run from `live/localstack`.

```bash
# 1. tree with dependencies
terragrunt list --tree --dag

# 2. PNG of the graph
terragrunt dag graph | dot -Tpng -o /tmp/dag.png && open /tmp/dag.png

# 3. only prod
terragrunt find --filter './prod/**'

# 4. units that read an account.hcl (double-star glob matches nested files)
terragrunt find --filter 'reading=**/account.hcl'

# 5. dev orders-bucket and everything that depends on it (braces escape a path inside a graph expression)
terragrunt find --filter '...{./dev/us-east-1/orders-bucket}'

# 6. plan everything except IAM roles (negation of a name glob)
terragrunt run --all --filter '!*-role' -- plan

# 7. destroy only the consumer roles, both accounts (name match; filters are strict includes)
terragrunt run --all --filter 'orders-consumer-role' -- destroy

# 8. re-apply only what is missing
terragrunt run --all --filter 'orders-consumer-role' -- apply

# 9. JSON run report; show non-successful units
terragrunt run --all --report-file /tmp/report.json -- plan
terragrunt run --all --report-schema-file /tmp/report.schema.json -- plan >/dev/null  # learn the field names
jq -r '.[] | select((.Result // .result) != "succeeded") | (.Name // .name)' /tmp/report.json
```

Verification for 7: `aws s3 ls --profile ls-dev | grep orders` and `aws sqs list-queues --profile ls-prod` still show resources; `aws iam get-role --role-name orders-consumer-dev --profile ls-dev` fails with `NoSuchEntity`.

---

## D6. Shared component configuration

`live/localstack/_units/orders-bucket.hcl`

```hcl
terraform {
  source = "${get_repo_root()}/modules//s3-bucket"
}

inputs = {
  name = "orders-data"
}
```

`live/localstack/_units/orders-queue.hcl`

```hcl
terraform {
  source = "${get_repo_root()}/modules//sqs-queue"
}

inputs = {
  name                       = "orders"
  visibility_timeout_seconds = 30
}
```

`live/localstack/_units/orders-table.hcl`

```hcl
terraform {
  source = "${get_repo_root()}/modules//dynamodb-table"
}

inputs = {
  name = "orders"
}
```

`live/localstack/_units/orders-consumer-role.hcl` — dependency paths are resolved relative to **the unit** that includes this file:

```hcl
terraform {
  source = "${get_repo_root()}/modules//iam-role"
}

dependency "bucket" {
  config_path                             = "../orders-bucket"
  mock_outputs                            = { bucket_arn = "arn:aws:s3:::mock-bucket" }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

dependency "queue" {
  config_path                             = "../orders-queue"
  mock_outputs                            = { queue_arn = "arn:aws:sqs:us-east-1:000000000000:mock-queue" }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

dependency "table" {
  config_path                             = "../orders-table"
  mock_outputs                            = { table_arn = "arn:aws:dynamodb:us-east-1:000000000000:table/mock-table" }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

inputs = {
  name        = "orders-consumer"
  bucket_arns = [dependency.bucket.outputs.bucket_arn]
  queue_arns  = [dependency.queue.outputs.queue_arn]
  table_arns  = [dependency.table.outputs.table_arn]
}
```

Every unit file now looks like this (dev bucket shown — single-line blocks are valid HCL):

```hcl
include "root" { path = find_in_parent_folders("root.hcl") }
include "target" { path = find_in_parent_folders("target.hcl") }
include "component" { path = "${get_repo_root()}/live/localstack/_units/orders-bucket.hcl" }
```

Prod bucket and table add only the differences (inputs are merged key by key):

```hcl
include "root" { path = find_in_parent_folders("root.hcl") }
include "target" { path = find_in_parent_folders("target.hcl") }
include "component" { path = "${get_repo_root()}/live/localstack/_units/orders-bucket.hcl" }

inputs = {
  versioning = true
}
```

Verify:

```bash
cd live/localstack
terragrunt run --all -- plan 2>&1 | grep -E 'No changes|to add|to change|to destroy'
wc -l */us-east-1/*/terragrunt.hcl
terragrunt find --filter 'reading=**/_units/orders-queue.hcl'
```

---

## D7. Rename without destroying

```bash
cd live/localstack/prod/us-east-1
sed -i '' 's#"../orders-table"#"../orders-ledger-table"#' orders-consumer-role/terragrunt.hcl   # (or edit _units/ if you did D6 — then dev changes too; rename in dev as well, or keep a prod-specific path)
cp -R orders-table orders-ledger-table
terragrunt backend migrate orders-table orders-ledger-table
rm -rf orders-table
(cd orders-ledger-table && terragrunt plan)       # No changes.
(cd orders-consumer-role && terragrunt plan)      # No changes.
aws s3 ls s3://tg-lab-state-222222222222/prod/us-east-1/ --profile ls-prod   # orders-table/ is gone
```

If you created the state bucket yourself (no versioning), `backend migrate` refuses; enable versioning (`aws s3api put-bucket-versioning … Status=Enabled`) or pass `--force` after understanding the risk.

---

## D8. Guard-rails

`live/root.hcl` additions:

```hcl
feature "allow_prod_apply" {
  default = false
}

terraform {
  extra_arguments "lock_timeout" {
    commands  = get_terraform_commands_that_need_locking()
    arguments = ["-lock-timeout=5m"]
  }

  before_hook "prod_guard" {
    commands = ["apply", "destroy"]
    execute  = ["sh", "-c", "echo 'Refusing to change prod. Re-run with --feature allow_prod_apply=true' >&2; exit 1"]
    if       = local.env == "prod" && !feature.allow_prod_apply.value
  }
}

errors {
  retry "transient" {
    retryable_errors = [
      "(?s).*ThrottlingException.*",
      "(?s).*RequestError: send request failed.*",
      "(?s).*connection reset by peer.*",
      "(?s).*connection refused.*",
    ]
    max_attempts       = 5
    sleep_interval_sec = 3
  }
}
```

Table units (or `_units/orders-table.hcl` if you did D6):

```hcl
feature "with_table" {
  default = true
}

exclude {
  if      = !feature.with_table.value
  actions = ["all"]
}
```

Tests:

```bash
cd live/localstack/prod && terragrunt run --all -- apply                                   # fails in the hook
terragrunt run --all --feature allow_prod_apply=true -- apply                              # proceeds
cd .. && terragrunt run --all --feature with_table=false -- plan                           # no table units listed
# terminal 1:
terragrunt run --all -- plan
# terminal 2, while terminal 1 is running:
docker restart localstack
```

The role units still plan without the table run because their dependency reads the table's outputs from state (or uses mocks during `plan`). Note the hook `if` uses `local.env` from `root.hcl` — hooks and their conditions are evaluated where they are defined.

---

## D9. Hub-and-spoke with state migration

```bash
# 0. Example 1 applied with the per-account target.hcl; commit
git commit -am "before hub-and-spoke"

# 1. apply Example 2 file changes (accounts, _bootstrap folders, hub target.hcl)

# 2. tooling bucket + deployer roles
cd live/localstack
terragrunt run --all --filter './*/_bootstrap/**' --backend-bootstrap -- apply

# 3. migrate the workload states (old backend config is remembered in each unit's .terragrunt-cache/.terraform)
terragrunt run --all --filter '!./*/_bootstrap/**' -- init -migrate-state -force-copy

# 4. prove no resource changes
terragrunt run --all --filter '!./*/_bootstrap/**' -- plan 2>&1 | grep -E 'No changes|Plan:'
aws s3 ls s3://tg-lab-state-333333333333 --recursive --profile ls-tooling
```

If a unit's cache was deleted (so Terraform no longer knows the old backend), copy the object by hand:

```bash
for env_id in dev:111111111111 prod:222222222222; do
  env=${env_id%%:*}; id=${env_id##*:}
  for key in $(aws s3 ls "s3://tg-lab-state-$id/$env/" --recursive --profile "ls-$env" | awk '{print $4}'); do
    aws s3 cp "s3://tg-lab-state-$id/$key" - --profile "ls-$env" \
      | aws s3 cp - "s3://tg-lab-state-333333333333/$id/$key" --profile ls-tooling
  done
done
```

**Why not `terragrunt backend migrate`?** It moves state **between two units** (a rename/move), using the same backend; here each unit stays where it is and the **backend** changes — across accounts, which `backend migrate` refuses. `init -migrate-state` is Terraform's mechanism for changing a unit's backend.

Check the provider: `cd dev/us-east-1/orders-bucket && terragrunt render --format json | jq -r '.generate.provider.contents' | grep -A2 assume_role`.

---

## D10. Grow the service catalog

`catalog/units/s3-bucket/terragrunt.hcl`

```hcl
include "root" {
  path = find_in_parent_folders("root.hcl")
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source = "${get_repo_root()}/modules//s3-bucket"
}

inputs = {
  name = values.name
}
```

Add to `catalog/stacks/service/terragrunt.stack.hcl`:

```hcl
unit "bucket" {
  enabled = try(values.with_bucket, false)
  source  = "${get_repo_root()}/catalog/units/s3-bucket"
  path    = "bucket"
  values = {
    name = "${values.name}-data"
  }
}
```

`live/localstack/dev/us-east-1/services/terragrunt.stack.hcl`

```hcl
locals {
  services = {
    payments  = { critical = true, with_bucket = false }
    invoices  = { critical = false, with_bucket = false }
    shipments = { critical = false, with_bucket = true }
  }
}

stack "service" {
  expansion {
    for_each = local.services
  }

  source = "${get_repo_root()}/catalog/stacks/service"
  path   = each.key # same paths as before → same state keys → no changes for existing services

  values = {
    name        = each.key
    critical    = each.value.critical
    with_bucket = each.value.with_bucket
  }
}
```

```bash
cd live/localstack/dev/us-east-1/services
terragrunt stack generate
terragrunt stack run plan        # payments/invoices: No changes; shipments: creates
terragrunt stack run apply
terragrunt stack output 'service["shipments"].queue.queue_url'
aws s3 ls --profile ls-dev | grep shipments
```

The key insight: an expansion element's **generated path** (`path = each.key`) is what determines the state key, so switching from two hand-written blocks to one expanded block is a pure refactor.

---

## D11. Depend on a whole stack

`live/k3d/lab/services-config/terragrunt.hcl`

```hcl
include "root" {
  path = find_in_parent_folders("root.hcl")
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source = "${get_repo_root()}/modules//k8s-configmap"
}

dependency "ns" {
  config_path                             = "../podinfo-ns"
  mock_outputs                            = { name = "podinfo" }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

dependency "services" {
  config_path = "${get_repo_root()}/live/localstack/dev/us-east-1/services"

  mock_outputs = {
    service = {
      payments  = { queue = { queue_url = "mock://payments" } }
      invoices  = { queue = { queue_url = "mock://invoices" } }
      shipments = { queue = { queue_url = "mock://shipments" } }
    }
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

inputs = {
  name      = "services"
  namespace = dependency.ns.outputs.name
  data = {
    for svc, units in dependency.services.outputs.service :
    "${upper(svc)}_QUEUE_URL" => units.queue.queue_url
  }
}
```

```bash
cd live/k3d/lab/services-config && terragrunt apply
kubectl -n podinfo get cm services -o yaml
```

**After `terragrunt stack clean`:** Terragrunt reads outputs only from **generated** units. With the `.terragrunt-stack` folder gone, the dependency finds no units, so `plan` silently falls back to the mocks (allowed for `plan`) — it "works", but with fake values, and `apply` would fail. Fix: `terragrunt stack generate` in the services directory, or run `terragrunt run --all` from a common parent (`live/`), which generates stacks before running.

---

## D12. App platform on k3d with an explicit stack

`catalog/units/k8s-namespace/terragrunt.hcl`

```hcl
include "root" {
  path = find_in_parent_folders("root.hcl")
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source = "${get_repo_root()}/modules//k8s-namespace"
}

inputs = {
  name = values.name
}
```

`catalog/units/podinfo/terragrunt.hcl`

```hcl
include "root" {
  path = find_in_parent_folders("root.hcl")
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source = "${get_repo_root()}/modules//helm-release"
}

dependency "ns" {
  config_path                             = values.ns_path
  mock_outputs                            = { name = "mock-ns" }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

inputs = {
  name       = values.name
  namespace  = dependency.ns.outputs.name
  repository = "https://stefanprodan.github.io/podinfo"
  chart      = "podinfo"

  values_yaml = yamlencode(merge({
    replicaCount = values.replicas
    ui           = { message = values.message }
    ingress = {
      enabled   = true
      className = "traefik"
      hosts = [{
        host  = "${values.name}.localtest.me"
        paths = [{ path = "/", pathType = "ImplementationSpecific" }]
      }]
    }
  }, try(values.extra_chart_values, {})))
}
```

`catalog/stacks/k8s-app/terragrunt.stack.hcl`

```hcl
unit "namespace" {
  source = "${get_repo_root()}/catalog/units/k8s-namespace"
  path   = "namespace"
  values = {
    name = values.name
  }
}

unit "release" {
  source = "${get_repo_root()}/catalog/units/podinfo"
  path   = "release"
  values = {
    name               = values.name
    ns_path            = "../namespace"
    replicas           = values.replicas
    message            = values.message
    extra_chart_values = try(values.extra_chart_values, {})
  }
}
```

`live/k3d/lab/apps/terragrunt.stack.hcl`

```hcl
locals {
  apps = {
    frontend = { replicas = 2, message = "front" }
    backend  = { replicas = 1, message = "back" }
  }
}

stack "app" {
  expansion {
    for_each = local.apps
  }

  source = "${get_repo_root()}/catalog/stacks/k8s-app"
  path   = each.key

  values = {
    name     = each.key
    replicas = each.value.replicas
    message  = each.value.message
  }
}
```

```bash
cd live/k3d/lab/apps
terragrunt stack run apply
curl -s http://frontend.localtest.me:8080 | jq -r .message   # front
curl -s http://backend.localtest.me:8080  | jq -r .message   # back
kubectl get deploy -A | grep podinfo
```

**Stretch:** run `helm repo add podinfo https://stefanprodan.github.io/podinfo && helm show values podinfo/podinfo | grep -n -i -A3 backend`. Current chart versions expose a list of backend URLs (named `backends` at the time of writing; older versions used a single `backend`). Pass it through `extra_chart_values`, e.g. for frontend: `extra_chart_values = { backends = ["http://backend-podinfo.backend:9898/echo"] }` — adjust the service name to what `kubectl -n backend get svc` shows — and test with `curl -s -X POST http://frontend.localtest.me:8080/api/echo`.

---

## D13. VPC, web servers and safe destroys

> **AWS required:** needs a real AWS account (profile `tg-lab`). Skip it while your account isn't ready and come back later.

`live/aws/sandbox/us-east-1/web-b/terragrunt.hcl` — copy of `web` with:

```hcl
inputs = {
  name         = "web-b"
  vpc_id       = dependency.vpc.outputs.vpc_id
  subnet_id    = dependency.vpc.outputs.public_subnets[1]
  allowed_cidr = "${local.my_ip}/32"
}
```

(Extend the mock: `public_subnets = ["subnet-00000000000000000", "subnet-11111111111111111"]`, otherwise the plan on mocks fails with an index error.)

Protect the VPC — add to `vpc/terragrunt.hcl`:

```hcl
prevent_destroy = true
```

Observed behaviour of `terragrunt run --all -- destroy` (order is reverse DAG): `web` and `web-b` are destroyed first; the `vpc` unit then fails with a "unit is protected by prevent_destroy" error, and the run summary reports it as failed. Nothing in the VPC is deleted.

Graph filter:

```bash
cd live/aws/sandbox
terragrunt run --all --filter '...vpc' -- plan        # vpc + web + web-b
```

NAT experiment:

```bash
terragrunt run --all --filter vpc --feature nat_gateway=true -- apply
aws ec2 describe-nat-gateways --filter Name=state,Values=available --query 'NatGateways[].NatGatewayId'
terragrunt run --all --filter vpc -- apply            # default false → NAT and its EIP removed
```

NAT gateway price in us-east-1 is about **$0.045 per hour** plus **$0.045 per GB** processed (check the VPC pricing page; prices change).

Final clean-up and verification:

```bash
sed -i '' '/prevent_destroy/d' us-east-1/vpc/terragrunt.hcl
terragrunt run --all -- destroy
aws ec2 describe-instances --filters Name=instance-state-name,Values=running --query 'Reservations[].Instances[].InstanceId'
aws ec2 describe-addresses --query 'Addresses[].PublicIp'
aws ec2 describe-vpcs --filters 'Name=tag:Name,Values=tg-lab-*' --query 'Vpcs[].VpcId'
```

All three must return `[]`.

---

## D14. Three ways to assume a role

> **AWS required:** needs a real AWS account (profile `tg-lab`). Skip it while your account isn't ready and come back later.

`modules/whoami/versions.tf`

```hcl
terraform {
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
  }
}
```

`modules/whoami/variables.tf`

```hcl
# This module has no input variables.
```

`modules/whoami/main.tf`

```hcl
data "aws_caller_identity" "current" {}
```

`modules/whoami/outputs.tf`

```hcl
output "arn" {
  description = "ARN of the identity Terraform runs as (e.g. an assumed-role ARN)."
  value       = data.aws_caller_identity.current.arn
}
```

`modules/whoami/README.md`

````markdown
# whoami

Reads the identity Terraform runs as and creates nothing, so it costs nothing. Drill 14 uses it to prove which role each assume-role mechanism produced.

## Usage

From a Terragrunt unit:

```hcl
terraform {
  source = "${get_repo_root()}/modules//whoami"
}

# no inputs
```

## Requirements

- Terraform >= 1.10
- Providers: `hashicorp/aws` ~> 6.0. The provider configuration (region, credentials) is generated by the Terragrunt target, not declared here.

## Inputs

None.

## Outputs

| Name | Description |
|---|---|
| `arn` | ARN of the identity Terraform runs as (e.g. an assumed-role ARN). |
````

`live/aws/sandbox/global/deployer-role/terragrunt.hcl`

```hcl
include "root" {
  path   = find_in_parent_folders("root.hcl")
  expose = true
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source = "${get_repo_root()}/modules//iam-role"
}

inputs = {
  name                   = "tg-deployer"
  trusted_services       = []
  trusted_principal_arns = ["arn:aws:iam::${include.root.locals.account_id}:root"]
  allow_all              = true
}
```

`live/aws/sandbox/global/whoami/terragrunt.hcl`

```hcl
include "root" {
  path = find_in_parent_folders("root.hcl")
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source = "${get_repo_root()}/modules//whoami"
}
```

```bash
export AWS_PROFILE=tg-lab
cd live/aws/sandbox/global
(cd deployer-role && terragrunt apply)
ROLE=$(cd deployer-role && terragrunt output -raw role_arn)    # …:role/tg-deployer-sandbox
cd whoami
```

**(a) Provider `assume_role`** (generated by `target.hcl`, session name `terragrunt`):

```bash
TG_LAB_DEPLOY_ROLE_ARN=$ROLE terragrunt apply -auto-approve
terragrunt output arn      # arn:aws:sts::<id>:assumed-role/tg-deployer-sandbox/terragrunt
```

**(b) Terragrunt `iam_role` attribute** — add to `whoami/terragrunt.hcl`:

```hcl
iam_role                     = "arn:aws:iam::${get_aws_account_id()}:role/tg-deployer-sandbox"
iam_assume_role_session_name = "tg-iam-role"
```

```bash
terragrunt apply -auto-approve      # (TG_LAB_DEPLOY_ROLE_ARN unset)
terragrunt output arn               # …/assumed-role/tg-deployer-sandbox/tg-iam-role
```

Remove the two lines afterwards.

**(c) Auth provider command** — `scripts/assume-deployer.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail
printf '{"awsRole":{"roleARN":"%s","roleSessionName":"tg-auth-cmd"}}' "$TG_LAB_ROLE"
```

```bash
chmod +x "$(git rev-parse --show-toplevel)/scripts/assume-deployer.sh"
TG_LAB_ROLE=$ROLE terragrunt apply -auto-approve --auth-provider-cmd "$(git rev-parse --show-toplevel)/scripts/assume-deployer.sh"
terragrunt output arn               # …/assumed-role/tg-deployer-sandbox/tg-auth-cmd
```

**Which mechanism affects HCL functions?** Only `--auth-provider-cmd`: it runs **before** configuration parsing, so `get_aws_account_id()`, `run_cmd` and dependency-output reads all use the assumed identity. `iam_role` is applied after parsing (functions use your original identity), and the provider-level `assume_role` affects only the Terraform AWS provider — not the backend, not Terragrunt's own AWS calls.

Clean up: `terragrunt destroy` in `whoami` (nothing to delete but clears state) and in `deployer-role`.

---

## D15. Tests, lint and policy

`modules/sqs-queue/variables.tf` — add validation:

```hcl
variable "max_receive_count" {
  type    = number
  default = 5

  validation {
    condition     = var.max_receive_count >= 1 && var.max_receive_count <= 10
    error_message = "max_receive_count must be between 1 and 10."
  }
}
```

In `modules/sqs-queue/main.tf`, add `sqs_managed_sse_enabled = true` to both queues (fixes the "SQS not encrypted" policy finding). Note the allowed range of `max_receive_count` (1–10) in the module's `README.md`.

`modules/sqs-queue/tests/queue.tftest.hcl`

```hcl
mock_provider "aws" {}

variables {
  name              = "orders"
  env               = "test"
  max_receive_count = 7
}

run "names_follow_convention" {
  command = plan

  assert {
    condition     = aws_sqs_queue.this.name == "orders-test"
    error_message = "Queue name must be <name>-<env>."
  }

  assert {
    condition     = aws_sqs_queue.dlq.name == "orders-test-dlq"
    error_message = "DLQ name must be <name>-<env>-dlq."
  }
}

run "redrive_uses_variable" {
  command = apply # mock provider: no real API calls; the DLQ ARN becomes a known fake value

  assert {
    condition     = jsondecode(aws_sqs_queue.this.redrive_policy).maxReceiveCount == 7
    error_message = "maxReceiveCount must come from var.max_receive_count."
  }
}

run "default_visibility_timeout" {
  command = plan

  assert {
    condition     = aws_sqs_queue.this.visibility_timeout_seconds == 30
    error_message = "Default visibility timeout must be 30 seconds."
  }
}

run "rejects_zero_receive_count" {
  command = plan

  variables {
    max_receive_count = 0
  }

  expect_failures = [var.max_receive_count]
}

run "encryption_enabled" {
  command = plan

  assert {
    condition     = aws_sqs_queue.this.sqs_managed_sse_enabled && aws_sqs_queue.dlq.sqs_managed_sse_enabled
    error_message = "Both queues must use SSE."
  }
}
```

```bash
cd modules/sqs-queue && terraform init -backend=false && terraform test
```

**tflint:** typical findings with the recommended preset are warnings such as a missing `required_version` in modules — fix by adding `required_version = ">= 1.10"` to each module's `terraform {}` block. Errors from the AWS ruleset (e.g. an invalid instance type) must be fixed, not suppressed.

**Checkov:** typical findings and decisions:

| Finding (ID varies by version) | Decision |
|---|---|
| SQS queue not encrypted | **Fix**: `sqs_managed_sse_enabled = true` |
| DynamoDB point-in-time recovery disabled | **Fix for prod** (already a variable), **skip** for dev with justification |
| DynamoDB/S3 not encrypted with a customer-managed KMS key | **Skip**: AWS-managed keys acceptable for a lab |
| S3 access logging / replication / lifecycle / event notifications | **Skip** with justification |
| IAM policy allows `*` (deployer role) | **Skip** for the lab deployer; never in production |

Put the skips in `.checkov.yaml` (Example 6c) and re-run the loop **without** `--soft-fail` until it exits 0.

---

## D16. Pipeline

> **AWS required:** needs a real AWS account (profile `tg-lab`). Skip it while your account isn't ready and come back later.

Expected observations:

1. **Unit-only PR** — the "Plan affected units" step chooses `--filter [origin/main...HEAD]`; the run report lists only `us-east-1/web`.
2. **Module PR** — `git diff` matches `^modules/`, scope is empty, all sandbox units are planned (the OIDC unit is excluded by its `exclude` block because `CI=true`).
3. **Merge** — the `apply` job shows "Waiting for review" for the `sandbox` environment (if reviewers are configured), then applies the saved plans.
4. **Broken change** — e.g. `instance_type = "t4g.huge"`: the plan fails (or tflint/AWS rejects it); the uploaded `report.json` shows the unit with a failed result and the reason.

Checks: repository **Secrets** contain no AWS keys (only optional `LOCALSTACK_AUTH_TOKEN` for D17); role ARNs are **Variables**. Finish with `terragrunt run --all -- destroy` locally in `live/aws/sandbox` (keep or destroy `global/github-oidc` as you prefer).

---

## D17. Capstone — integration tests in CI with LocalStack

Add this job to `.github/workflows/infra.yml`:

```yaml
  integration:
    if: github.event_name == 'pull_request'
    needs: checks
    runs-on: ubuntu-latest
    timeout-minutes: 15
    services:
      localstack:
        image: localstack/localstack:latest
        ports:
          - 4566:4566
        env:
          LOCALSTACK_AUTH_TOKEN: ${{ secrets.LOCALSTACK_AUTH_TOKEN }}
          SERVICES: s3,sts,iam,sqs,dynamodb,kms,ssm
    steps:
      - uses: actions/checkout@v5
      - uses: jdx/mise-action@v4

      - name: AWS profiles for the emulated accounts
        run: |
          mkdir -p ~/.aws
          for pair in dev:111111111111 prod:222222222222 tooling:333333333333; do
            name="${pair%%:*}"; id="${pair##*:}"
            cat >> ~/.aws/config <<EOF
          [profile ls-${name}]
          region = us-east-1
          endpoint_url = http://localhost:4566

          EOF
            cat >> ~/.aws/credentials <<EOF
          [ls-${name}]
          aws_access_key_id = ${id}
          aws_secret_access_key = test

          EOF
          done
          cat ~/.aws/config

      - name: Wait for LocalStack
        run: |
          for i in $(seq 1 60); do
            curl -sf http://localhost:4566/_localstack/health | jq -e '.services.s3 == "available" or .services.s3 == "running"' && exit 0
            sleep 2
          done
          echo "LocalStack did not become healthy" && exit 1

      - name: Integration test
        run: ./scripts/it-orders.sh
```

Notes:

- `scripts/it-orders.sh` already destroys in a `trap`, so the job leaves nothing behind even on failure.
- Secrets are not available to workflows triggered from forks; this job is for your own branches.
- To see a red run, rename the `queue_url` output in `modules/sqs-queue` — the script's `terragrunt output -raw queue_url` fails and the job fails.
- The Hobby plan allows CI use for personal, non-commercial projects only.

---

## Answers to the self-check questions

1. `locals` are evaluated before `dependency` blocks in Terragrunt's fixed parsing order, so dependency outputs do not exist yet.
2. The state key is derived from the folder path, so a renamed folder points at an empty state and Terraform plans to recreate everything. Copy the folder, run `terragrunt backend migrate old new`, then delete the old folder.
3. `--backend-bootstrap` (or `terragrunt backend bootstrap`). In 1.x creating cloud resources implicitly was made opt-in so that a typo in a bucket name cannot silently create a new, empty state store.
4. When you need only ordering and no outputs — for example a unit that must run after a DNS zone exists but reads its ID elsewhere.
5. `-auto-approve` for `apply` and `destroy`, because all units share one terminal and cannot each prompt.
6. It selects units whose files changed between the two Git references. It misses units affected only through shared files outside their folders (modules, root/target files) unless you handle those separately.
7. One directory per `unit`/`stack` block under `.terragrunt-stack/<path>`, each with a `terragrunt.hcl` (or `terragrunt.stack.hcl`) copied from the source and a `terragrunt.values.hcl` containing the values.
8. `values` are passed from a stack file to a unit/stack template (read as `values.x`); `inputs` are passed from a unit to Terraform variables.
9. Because the apply would create real resources configured with fake IDs/ARNs, or fail half-way; mocks are only placeholders to let a plan of a new environment render.
10. When a job uses a GitHub Environment, the OIDC `sub` claim becomes `repo:<owner>/<repo>:environment:<name>`; binding the apply role to the environment means only jobs that passed the environment's protection rules can assume it.
