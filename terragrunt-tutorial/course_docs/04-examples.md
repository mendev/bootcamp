# Module 4 — Worked Examples

Seven complete examples that build on the foundation from Module 3 Part A (`modules/`, `live/root.hcl`, `live/region.hcl`, `live/localstack/target.hcl`, account and region files). Every file needed is listed in full or referenced explicitly.

| # | Example | Target | Concepts |
|---|---|---|---|
| 1 | Orders service, dev + prod | LocalStack | units, includes, hierarchy, dependencies, mocks, `run --all` |
| 2 | Hub-and-spoke multi-account | LocalStack | central state, cross-account roles, hierarchy overrides, filters |
| 3 | Kubernetes platform | k3d | non-AWS target, local backend, Helm, feature flags, cross-target dependency |
| 4 | Web server in a VPC | Real AWS | registry modules, `run_cmd`, feature-flagged cost, account guard |
| 5 | Service catalog with explicit stacks | LocalStack | `terragrunt.stack.hcl`, catalog, values, nested stacks |
| 6 | Testing and policy | LocalStack + local | `terraform test`, tflint hook, Checkov on JSON plans, integration script |
| 7 | CI/CD pipeline | GitHub Actions → real AWS | OIDC, plan/apply roles, affected units, run reports |

---

## Example 1 — Orders service in dev and prod (LocalStack)

### Goal

Deploy a small "orders" service — bucket, queue, table and a consumer IAM role that can use all three — into two LocalStack accounts, with zero duplicated backend or provider code.

### Files

```text
live/localstack/
├── target.hcl                         (Module 3, A4)
├── dev/
│   ├── account.hcl                    (A2: 111111111111, ls-dev)
│   └── us-east-1/
│       ├── region.hcl
│       ├── orders-bucket/terragrunt.hcl
│       ├── orders-queue/terragrunt.hcl
│       ├── orders-table/terragrunt.hcl
│       └── orders-consumer-role/terragrunt.hcl
└── prod/
    ├── account.hcl                    (A2: 222222222222, ls-prod)
    └── us-east-1/ … same four units, different inputs
```

`dev/us-east-1/orders-bucket/terragrunt.hcl` — as in Module 3 A5.

`dev/us-east-1/orders-queue/terragrunt.hcl`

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
  name                       = "orders"
  visibility_timeout_seconds = 30
}
```

`dev/us-east-1/orders-table/terragrunt.hcl`

```hcl
include "root" {
  path = find_in_parent_folders("root.hcl")
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source = "${get_repo_root()}/modules//dynamodb-table"
}

inputs = {
  name = "orders"
}
```

`dev/us-east-1/orders-consumer-role/terragrunt.hcl`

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

dependency "bucket" {
  config_path = "../orders-bucket"
  mock_outputs = {
    bucket_arn = "arn:aws:s3:::mock-bucket"
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

dependency "queue" {
  config_path = "../orders-queue"
  mock_outputs = {
    queue_arn = "arn:aws:sqs:us-east-1:000000000000:mock-queue"
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

dependency "table" {
  config_path = "../orders-table"
  mock_outputs = {
    table_arn = "arn:aws:dynamodb:us-east-1:000000000000:table/mock-table"
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

inputs = {
  name        = "orders-consumer"
  bucket_arns = [dependency.bucket.outputs.bucket_arn]
  queue_arns  = [dependency.queue.outputs.queue_arn]
  table_arns  = [dependency.table.outputs.table_arn]
}
```

For **prod**, copy the four unit folders and change only what differs:

```bash
cp -R live/localstack/dev/us-east-1/orders-* live/localstack/prod/us-east-1/
```

Then edit two inputs:

- `prod/us-east-1/orders-bucket`: `inputs = { name = "orders-data", versioning = true }`
- `prod/us-east-1/orders-table`: `inputs = { name = "orders", point_in_time_recovery = true }`

The `env`, account, profile, state bucket and state key all come from the hierarchy — nothing else changes.

### Run

```bash
cd live/localstack
terragrunt list --tree --dag
terragrunt run --all --backend-bootstrap -- init     # creates tg-lab-state-111… and tg-lab-state-222…
terragrunt run --all -- plan                         # consumer roles plan against mock outputs
terragrunt run --all -- apply
```

### Verify

```bash
aws s3 ls --profile ls-dev  | grep orders     # orders-data-dev-111111111111
aws s3 ls --profile ls-prod | grep orders     # orders-data-prod-222222222222
aws iam get-role-policy --role-name orders-consumer-dev --policy-name access --profile ls-dev \
  --query 'PolicyDocument.Statement[].Sid'    # ["S3","SQS","DynamoDB"]
aws s3 ls s3://tg-lab-state-111111111111 --recursive --profile ls-dev
# dev/us-east-1/orders-bucket/terraform.tfstate …  ← the key mirrors the folder path
```

### Discussion

- **Where did `env = "dev"` come from?** `root.hcl` read `dev/account.hcl` from the unit's location and passed `inputs.env`.
- **Why did the first plan work although nothing existed?** Mock outputs, allowed for `plan`.
- **What does `run --all apply` do differently?** It applies in DAG order: bucket, queue and table in parallel, then the role. It also auto-approves each unit.

### Clean up

```bash
cd live/localstack && terragrunt run --all -- destroy
```

---

## Example 2 — Hub-and-spoke multi-account (LocalStack)

### Goal

Move from "every account has its own state bucket and we log in to every account" to the pattern used by real organisations:

- **tooling** (333333333333) — the only identity we use, and the central state bucket;
- **dev** (111…) and **prod** (222…) — each has a `tg-deployer-<env>` role trusting tooling;
- every unit assumes the deployer role of its account.

> LocalStack's free plan emulates multiple accounts and role assumption but does not enforce IAM policies. The wiring is real; the permission checks are not.

### Step 0 — check that cross-account assume-role works in your emulator

```bash
CREDS=$(aws sts assume-role --profile ls-tooling \
  --role-arn arn:aws:iam::111111111111:role/anything --role-session-name test \
  --query Credentials --output json)
AWS_ACCESS_KEY_ID=$(echo $CREDS | jq -r .AccessKeyId) \
AWS_SECRET_ACCESS_KEY=$(echo $CREDS | jq -r .SecretAccessKey) \
AWS_SESSION_TOKEN=$(echo $CREDS | jq -r .SessionToken) \
aws sts get-caller-identity --endpoint-url http://localhost:4566 --query Arn
# expected: an assumed-role ARN in account 111111111111
```

If the account is not `111111111111`, your LocalStack version does not switch accounts on assume-role; keep the exercise but remove `allowed_account_ids` from the provider for this example.

### Step 1 — destroy Example 1 (its state lives in per-account buckets)

```bash
cd live/localstack && terragrunt run --all -- destroy
```

### Step 2 — account files

`live/localstack/tooling/account.hcl`

```hcl
locals {
  target     = "localstack"
  env        = "tooling"
  account_id = "333333333333"
  profile    = "ls-tooling"
}
```

`live/localstack/dev/account.hcl` (replace)

```hcl
locals {
  target          = "localstack"
  env             = "dev"
  account_id      = "111111111111"
  profile         = "ls-tooling" # we always authenticate as tooling …
  deploy_role_arn = "arn:aws:iam::111111111111:role/tg-deployer-dev" # … and assume this role
}
```

`live/localstack/prod/account.hcl` — the same with `222222222222`, `prod` and `tg-deployer-prod`.

**Bootstrap override.** The deployer role cannot be created by assuming itself. A closer `account.hcl` in a `_bootstrap` folder overrides the account's file for the units below it:

`live/localstack/dev/_bootstrap/account.hcl`

```hcl
locals {
  target     = "localstack"
  env        = "dev"
  account_id = "111111111111"
  profile    = "ls-dev" # direct credentials, no role — bootstrap only
}
```

(and `prod/_bootstrap/account.hcl` with `ls-prod`.)

### Step 3 — the deployer role units

`live/localstack/dev/_bootstrap/deployer-role/terragrunt.hcl` (same file under `prod/_bootstrap/`)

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

inputs = {
  name                   = "tg-deployer"
  trusted_services       = []
  trusted_principal_arns = ["arn:aws:iam::333333333333:root"]
  allow_all              = true
}
```

### Step 4 — hub-mode `target.hcl`

Replace `live/localstack/target.hcl`:

```hcl
locals {
  account_vars = read_terragrunt_config(find_in_parent_folders("account.hcl"))
  region_vars  = read_terragrunt_config(find_in_parent_folders("region.hcl"))

  env             = local.account_vars.locals.env
  account_id      = local.account_vars.locals.account_id
  profile         = local.account_vars.locals.profile
  deploy_role_arn = try(local.account_vars.locals.deploy_role_arn, "")
  aws_region      = local.region_vars.locals.aws_region
  endpoint        = get_env("LOCALSTACK_ENDPOINT", "http://localhost:4566")

  # The hub: one identity, one state bucket
  state_account = "333333333333"
  state_profile = "ls-tooling"

  default_tags = {
    project    = "tg-lab"
    env        = local.env
    managed_by = "terragrunt"
  }
}

remote_state {
  backend = "s3"
  generate = {
    path      = "backend.tf"
    if_exists = "overwrite_terragrunt"
  }
  config = {
    bucket       = "tg-lab-state-${local.state_account}"
    key          = "${local.account_id}/${path_relative_to_include("target")}/terraform.tfstate"
    region       = "us-east-1"
    profile      = local.state_profile
    encrypt      = true
    use_lockfile = true

    endpoints                   = { s3 = local.endpoint, sts = local.endpoint }
    use_path_style              = true
    skip_credentials_validation = true
    skip_requesting_account_id  = true
    skip_metadata_api_check     = true
    bucket_sse_algorithm        = "AES256"
  }
}

generate "provider" {
  path      = "provider.tf"
  if_exists = "overwrite_terragrunt"
  contents  = <<-EOF
    provider "aws" {
      region              = "${local.aws_region}"
      profile             = "${local.profile}"
      allowed_account_ids = ["${local.account_id}"]

      skip_credentials_validation = true
      skip_metadata_api_check     = true
      s3_use_path_style           = true

    %{~ if local.deploy_role_arn != "" }
      assume_role {
        role_arn     = "${local.deploy_role_arn}"
        session_name = "terragrunt-${local.env}"
      }
    %{~ endif }

      endpoints {
        s3       = "${local.endpoint}"
        sts      = "${local.endpoint}"
        iam      = "${local.endpoint}"
        sqs      = "${local.endpoint}"
        dynamodb = "${local.endpoint}"
        kms      = "${local.endpoint}"
        ssm      = "${local.endpoint}"
      }

      default_tags {
        tags = ${jsonencode(local.default_tags)}
      }
    }
  EOF
}
```

### Step 5 — run in the right order

```bash
cd live/localstack
terragrunt find --filter './*/_bootstrap/**'                          # 2 units
terragrunt run --all --filter './*/_bootstrap/**' --backend-bootstrap -- apply
terragrunt run --all --filter '!./*/_bootstrap/**' -- apply
```

### Verify

```bash
aws s3 ls s3://tg-lab-state-333333333333 --recursive --profile ls-tooling
# 111111111111/dev/_bootstrap/deployer-role/terraform.tfstate
# 111111111111/dev/us-east-1/orders-bucket/terraform.tfstate
# 222222222222/prod/us-east-1/orders-bucket/terraform.tfstate …
aws s3 ls --profile ls-dev  | grep orders     # resources still land in the workload accounts
aws s3 ls --profile ls-prod | grep orders
aws s3 ls --profile ls-tooling | grep orders  # nothing — tooling holds only state
cd dev/us-east-1/orders-bucket && terragrunt render --format json | jq -r '.generate.provider.contents' | grep role_arn
```

### Discussion

- `find_in_parent_folders("account.hcl")` returns the **nearest** file — that is how `_bootstrap` overrides its account.
- State keys are prefixed with the **workload account ID** so two accounts cannot collide in the shared bucket.
- `allowed_account_ids` checks the identity **after** the role is assumed — a wrong role ARN fails fast.
- In real AWS, the tooling identity would be the CI role (Example 7), and IAM would limit what each deployer role can do.

---

## Example 3 — Kubernetes platform on k3d

### Goal

Show that Terragrunt is not AWS-specific: deploy a namespace, an app (Helm chart *podinfo*) and a ConfigMap whose content comes **from a LocalStack unit's output** — a cross-target dependency.

### Modules

`modules/k8s-namespace/versions.tf`

```hcl
terraform {
  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = ">= 2.30"
    }
  }
}
```

`modules/k8s-namespace/variables.tf`

```hcl
variable "name" {
  description = "Namespace name."
  type        = string
}

variable "env" {
  description = "Environment name, stored as the `env` label."
  type        = string
}
```

`modules/k8s-namespace/main.tf`

```hcl
resource "kubernetes_namespace_v1" "this" {
  metadata {
    name = var.name
    labels = {
      "app.kubernetes.io/managed-by" = "terragrunt"
      env                            = var.env
    }
  }
}
```

`modules/k8s-namespace/outputs.tf`

```hcl
output "name" {
  description = "Name of the namespace, as created."
  value       = kubernetes_namespace_v1.this.metadata[0].name
}
```

`modules/k8s-namespace/README.md`

````markdown
# k8s-namespace

Creates a Kubernetes namespace labelled with the environment and `app.kubernetes.io/managed-by = terragrunt`.

## Usage

From a Terragrunt unit:

```hcl
terraform {
  source = "${get_repo_root()}/modules//k8s-namespace"
}

inputs = {
  name = "podinfo"
}
```

`env` is passed to every unit by `live/root.hcl`, so units do not set it.

## Requirements

- Terraform >= 1.10
- Providers: `hashicorp/kubernetes` >= 2.30. The provider configuration (region, credentials) is generated by the Terragrunt target, not declared here.

## Inputs

| Name | Description | Type | Default | Required |
|---|---|---|---|---|
| `name` | Namespace name. | `string` | — | yes |
| `env` | Environment name, stored as the `env` label. | `string` | — | yes |

## Outputs

| Name | Description |
|---|---|
| `name` | Name of the namespace, as created. |
````

`modules/k8s-configmap/versions.tf`

```hcl
terraform {
  required_providers {
    kubernetes = {
      source  = "hashicorp/kubernetes"
      version = ">= 2.30"
    }
  }
}
```

`modules/k8s-configmap/variables.tf`

```hcl
variable "name" {
  description = "ConfigMap name."
  type        = string
}

variable "namespace" {
  description = "Namespace to create the ConfigMap in (must exist)."
  type        = string
}

variable "data" {
  description = "Key/value pairs stored in the ConfigMap."
  type        = map(string)
}
```

`modules/k8s-configmap/main.tf`

```hcl
resource "kubernetes_config_map_v1" "this" {
  metadata {
    name      = var.name
    namespace = var.namespace
  }
  data = var.data
}
```

`modules/k8s-configmap/outputs.tf`

```hcl
output "name" {
  description = "Name of the ConfigMap."
  value       = kubernetes_config_map_v1.this.metadata[0].name
}
```

`modules/k8s-configmap/README.md`

````markdown
# k8s-configmap

Creates a Kubernetes ConfigMap from a map of strings. In Example 3 its data comes from a LocalStack unit's output (a cross-target dependency).

## Usage

From a Terragrunt unit:

```hcl
terraform {
  source = "${get_repo_root()}/modules//k8s-configmap"
}

inputs = {
  name      = "app-config"
  namespace = dependency.ns.outputs.name
  data = {
    ORDERS_BUCKET = dependency.orders_bucket.outputs.bucket_name
  }
}
```

## Requirements

- Terraform >= 1.10
- Providers: `hashicorp/kubernetes` >= 2.30. The provider configuration (region, credentials) is generated by the Terragrunt target, not declared here.

## Inputs

| Name | Description | Type | Default | Required |
|---|---|---|---|---|
| `name` | ConfigMap name. | `string` | — | yes |
| `namespace` | Namespace to create the ConfigMap in (must exist). | `string` | — | yes |
| `data` | Key/value pairs stored in the ConfigMap. | `map(string)` | — | yes |

## Outputs

| Name | Description |
|---|---|
| `name` | Name of the ConfigMap. |
````

`modules/helm-release/versions.tf`

```hcl
terraform {
  required_providers {
    helm = {
      source  = "hashicorp/helm"
      version = "~> 3.0"
    }
  }
}
```

`modules/helm-release/variables.tf`

```hcl
variable "name" {
  description = "Helm release name."
  type        = string
}

variable "namespace" {
  description = "Namespace to install into (must exist)."
  type        = string
}

variable "repository" {
  description = "URL of the chart repository."
  type        = string
}

variable "chart" {
  description = "Chart name."
  type        = string
}

variable "chart_version" {
  description = "Chart version to install; null installs the latest."
  type        = string
  default     = null
}

variable "values_yaml" {
  description = "Chart values as a YAML string (build it with yamlencode() in Terragrunt)."
  type        = string
  default     = ""
}
```

`modules/helm-release/main.tf`

```hcl
resource "helm_release" "this" {
  name       = var.name
  namespace  = var.namespace
  repository = var.repository
  chart      = var.chart
  version    = var.chart_version
  values     = var.values_yaml == "" ? [] : [var.values_yaml]
  wait       = true
  timeout    = 300
}
```

`modules/helm-release/outputs.tf`

```hcl
output "name" {
  description = "Name of the release."
  value       = helm_release.this.name
}

output "namespace" {
  description = "Namespace of the release."
  value       = helm_release.this.namespace
}
```

`modules/helm-release/README.md`

````markdown
# helm-release

Installs a Helm chart. Values are passed as one YAML string, because Terragrunt hands inputs to Terraform as `TF_VAR_*` environment variables.

## Usage

From a Terragrunt unit:

```hcl
terraform {
  source = "${get_repo_root()}/modules//helm-release"
}

inputs = {
  name        = "podinfo"
  namespace   = dependency.ns.outputs.name
  repository  = "https://stefanprodan.github.io/podinfo"
  chart       = "podinfo"
  values_yaml = yamlencode({ replicaCount = 1 })
}
```

## Requirements

- Terraform >= 1.10
- Providers: `hashicorp/helm` ~> 3.0. The provider configuration (region, credentials) is generated by the Terragrunt target, not declared here.

## Inputs

| Name | Description | Type | Default | Required |
|---|---|---|---|---|
| `name` | Helm release name. | `string` | — | yes |
| `namespace` | Namespace to install into (must exist). | `string` | — | yes |
| `repository` | URL of the chart repository. | `string` | — | yes |
| `chart` | Chart name. | `string` | — | yes |
| `chart_version` | Chart version to install; null installs the latest. | `string` | `null` | no |
| `values_yaml` | Chart values as a YAML string (build it with yamlencode() in Terragrunt). | `string` | `""` | no |

## Outputs

| Name | Description |
|---|---|
| `name` | Name of the release. |
| `namespace` | Namespace of the release. |
````

> Values are passed as a YAML **string** on purpose: Terragrunt hands inputs to Terraform as `TF_VAR_*` environment variables, and a variable without a precise complex type would receive a plain string anyway.

### Target and hierarchy

`live/k3d/lab/account.hcl`

```hcl
locals {
  target       = "k3d"
  env          = "lab"
  kube_context = "k3d-tg-lab"
}
```

`live/k3d/target.hcl`

```hcl
locals {
  account_vars = read_terragrunt_config(find_in_parent_folders("account.hcl"))
  kube_context = local.account_vars.locals.kube_context
}

# Local state, one file per unit, outside the cache directories
remote_state {
  backend = "local"
  generate = {
    path      = "backend.tf"
    if_exists = "overwrite_terragrunt"
  }
  config = {
    path = "${get_repo_root()}/.state/k3d/${path_relative_to_include("target")}/terraform.tfstate"
  }
}

generate "provider" {
  path      = "provider.tf"
  if_exists = "overwrite_terragrunt"
  contents  = <<-EOF
    provider "kubernetes" {
      config_path    = pathexpand("~/.kube/config")
      config_context = "${local.kube_context}"
    }

    provider "helm" {
      kubernetes = {
        config_path    = pathexpand("~/.kube/config")
        config_context = "${local.kube_context}"
      }
    }
  EOF
}
```

> **Note on providers that are configured but not required.** Terraform installs any provider that appears in a `provider` block, even if the module does not use it, so both providers are downloaded for every k3d unit. This is harmless and keeps one target file; the provider cache makes it cheap.

### Units

`live/k3d/lab/podinfo-ns/terragrunt.hcl`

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
  name = "podinfo"
}
```

`live/k3d/lab/podinfo/terragrunt.hcl`

```hcl
include "root" {
  path   = find_in_parent_folders("root.hcl")
  expose = true
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source = "${get_repo_root()}/modules//helm-release"
}

feature "replicas" {
  default = 1
}

dependency "ns" {
  config_path = "../podinfo-ns"
  mock_outputs = {
    name = "podinfo"
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

inputs = {
  name       = "podinfo"
  namespace  = dependency.ns.outputs.name
  repository = "https://stefanprodan.github.io/podinfo"
  chart      = "podinfo"
  # chart_version = "x.y.z"  # pin after: helm repo add podinfo https://stefanprodan.github.io/podinfo && helm search repo podinfo

  values_yaml = yamlencode({
    replicaCount = feature.replicas.value
    ui = {
      message = "Hello from Terragrunt (${include.root.locals.env})"
    }
    ingress = {
      enabled   = true
      className = "traefik"
      hosts = [{
        host  = "podinfo.localtest.me"
        paths = [{ path = "/", pathType = "ImplementationSpecific" }]
      }]
    }
  })
}
```

`live/k3d/lab/app-config/terragrunt.hcl` — **cross-target dependency** on a LocalStack unit:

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
  config_path = "../podinfo-ns"
  mock_outputs = {
    name = "podinfo"
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

dependency "orders_bucket" {
  config_path = "${get_repo_root()}/live/localstack/dev/us-east-1/orders-bucket"
  mock_outputs = {
    bucket_name = "mock-bucket"
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

inputs = {
  name      = "app-config"
  namespace = dependency.ns.outputs.name
  data = {
    ORDERS_BUCKET = dependency.orders_bucket.outputs.bucket_name
    AWS_ENDPOINT  = "http://host.k3d.internal:4566"
  }
}
```

### Run

```bash
# the LocalStack dev bucket from Example 1 should exist (apply it if not)
cd live/k3d/lab
terragrunt list --tree --dag
terragrunt run --all -- apply                  # orders-bucket is an *external* dependency: read, not applied
curl -s http://podinfo.localtest.me:8080 | jq .message
kubectl -n podinfo get cm app-config -o jsonpath='{.data.ORDERS_BUCKET}'; echo

terragrunt run --all --feature replicas=3 -- apply
kubectl -n podinfo get deploy podinfo
```

### Discussion

- The **same `root.hcl`** serves Kubernetes units; only `target.hcl` differs. `account_id` is empty here thanks to `try()`.
- The `orders-bucket` dependency is **outside** the current directory: Terragrunt reads its outputs (from LocalStack S3 state) but does not run it — external dependencies are excluded from the queue by default.
- `feature "replicas"` changes behaviour without editing files — handy for "scale up for a demo".

### Clean up

```bash
cd live/k3d/lab && terragrunt run --all -- destroy
```

---

## Example 4 — Web server in a VPC (real AWS)

> **AWS required:** needs a real AWS account (profile `tg-lab`). Skip it while your account isn't ready and come back later.

### Goal

Deploy a VPC from the public registry and a tiny nginx server, keep cost in cents, and practise the account guard and feature-flagged cost. **Cost:** ≈ $0.01/hour without NAT; ≈ $0.06/hour with NAT. Destroy when done.

### Prerequisites

- `live/aws/target.hcl` and `live/aws/sandbox/account.hcl` from Module 3, B11 (your account ID filled in).
- `live/aws/sandbox/us-east-1/region.hcl` with `aws_region = "us-east-1"`.
- `export AWS_PROFILE=tg-lab` and a valid SSO session.

### Module

`modules/web-server/versions.tf`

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

`modules/web-server/variables.tf`

```hcl
variable "name" {
  description = "Name prefix for the instance and its security group."
  type        = string
}

variable "env" {
  description = "Environment name; part of resource names and the web page."
  type        = string
}

variable "vpc_id" {
  description = "VPC for the security group."
  type        = string
}

variable "subnet_id" {
  description = "Public subnet for the instance."
  type        = string
}

variable "allowed_cidr" {
  description = "CIDR allowed to reach port 80 (your public IP /32)."
  type        = string
}

variable "instance_type" {
  description = "EC2 instance type; must be ARM64 (Graviton) because the AMI is arm64."
  type        = string
  default     = "t4g.nano"
}
```

`modules/web-server/main.tf`

```hcl
data "aws_ssm_parameter" "al2023_arm64" {
  name = "/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-arm64"
}

resource "aws_security_group" "web" {
  name_prefix = "${var.name}-${var.env}-"
  description = "HTTP from the student's IP"
  vpc_id      = var.vpc_id

  ingress {
    description = "HTTP"
    from_port   = 80
    to_port     = 80
    protocol    = "tcp"
    cidr_blocks = [var.allowed_cidr]
  }

  egress {
    description = "All outbound"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }

  lifecycle {
    create_before_destroy = true
  }
}

resource "aws_instance" "web" {
  ami                         = data.aws_ssm_parameter.al2023_arm64.insecure_value
  instance_type               = var.instance_type
  subnet_id                   = var.subnet_id
  vpc_security_group_ids      = [aws_security_group.web.id]
  associate_public_ip_address = true
  user_data_replace_on_change = true

  metadata_options {
    http_tokens = "required"
  }

  root_block_device {
    encrypted = true
  }

  user_data = <<-EOT
    #!/bin/bash
    dnf install -y nginx
    echo "<h1>tg-lab ${var.env}</h1>" > /usr/share/nginx/html/index.html
    systemctl enable --now nginx
  EOT

  tags = {
    Name = "${var.name}-${var.env}"
  }
}
```

`modules/web-server/outputs.tf`

```hcl
output "instance_id" {
  description = "ID of the EC2 instance."
  value       = aws_instance.web.id
}

output "public_url" {
  description = "HTTP URL of the instance's public IP."
  value       = "http://${aws_instance.web.public_ip}"
}
```

`modules/web-server/README.md`

````markdown
# web-server

Runs one Amazon Linux 2023 ARM64 instance with nginx in a public subnet, reachable on port 80 only from `allowed_cidr`. IMDSv2 is required and the root volume is encrypted.

## Usage

From a Terragrunt unit:

```hcl
terraform {
  source = "${get_repo_root()}/modules//web-server"
}

inputs = {
  name         = "web"
  vpc_id       = dependency.vpc.outputs.vpc_id
  subnet_id    = dependency.vpc.outputs.public_subnets[0]
  allowed_cidr = "${local.my_ip}/32"
}
```

`env` is passed to every unit by `live/root.hcl`, so units do not set it.

## Requirements

- Terraform >= 1.10
- Providers: `hashicorp/aws` ~> 6.0. The provider configuration (region, credentials) is generated by the Terragrunt target, not declared here.

## Inputs

| Name | Description | Type | Default | Required |
|---|---|---|---|---|
| `name` | Name prefix for the instance and its security group. | `string` | — | yes |
| `env` | Environment name; part of resource names and the web page. | `string` | — | yes |
| `vpc_id` | VPC for the security group. | `string` | — | yes |
| `subnet_id` | Public subnet for the instance. | `string` | — | yes |
| `allowed_cidr` | CIDR allowed to reach port 80 (your public IP /32). | `string` | — | yes |
| `instance_type` | EC2 instance type; must be ARM64 (Graviton) because the AMI is arm64. | `string` | `"t4g.nano"` | no |

## Outputs

| Name | Description |
|---|---|
| `instance_id` | ID of the EC2 instance. |
| `public_url` | HTTP URL of the instance's public IP. |
````

### Units

`live/aws/sandbox/us-east-1/vpc/terragrunt.hcl`

```hcl
include "root" {
  path   = find_in_parent_folders("root.hcl")
  expose = true
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source  = "tfr:///terraform-aws-modules/vpc/aws"
  version = "~> 6.0"
}

feature "nat_gateway" {
  default = false
}

locals {
  region = include.root.locals.aws_region
}

inputs = {
  name            = "tg-lab-${include.root.locals.env}"
  cidr            = "10.42.0.0/16"
  azs             = ["${local.region}a", "${local.region}b"]
  public_subnets  = ["10.42.0.0/24", "10.42.1.0/24"]
  private_subnets = ["10.42.10.0/24", "10.42.11.0/24"]

  enable_nat_gateway = feature.nat_gateway.value
  single_nat_gateway = true
}
```

`live/aws/sandbox/us-east-1/web/terragrunt.hcl`

```hcl
include "root" {
  path = find_in_parent_folders("root.hcl")
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source = "${get_repo_root()}/modules//web-server"
}

locals {
  my_ip = trimspace(run_cmd("--terragrunt-quiet", "curl", "-s", "https://checkip.amazonaws.com"))
}

dependency "vpc" {
  config_path = "../vpc"
  mock_outputs = {
    vpc_id         = "vpc-00000000000000000"
    public_subnets = ["subnet-00000000000000000"]
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

inputs = {
  name         = "web"
  vpc_id       = dependency.vpc.outputs.vpc_id
  subnet_id    = dependency.vpc.outputs.public_subnets[0]
  allowed_cidr = "${local.my_ip}/32"
}
```

### Run

```bash
export AWS_PROFILE=tg-lab
cd live/aws/sandbox
terragrunt run --all --backend-bootstrap -- init
terragrunt run --all -- plan
terragrunt run --all -- apply
URL=$(cd us-east-1/web && terragrunt output -raw public_url)
sleep 60 && curl -s "$URL"          # <h1>tg-lab sandbox</h1>

# Cost lever: NAT only when needed
terragrunt run --all --filter vpc --feature nat_gateway=true -- plan    # shows +1 NAT gateway, +1 EIP
```

### Prove the account guard

The state bucket name follows the *real* credentials (`get_aws_account_id()` in `target.hcl`), while `allowed_account_ids` comes from what `account.hcl` *says* the account should be. Simulate "credentials for the wrong account":

```bash
cp account.hcl /tmp/account.hcl.bak
sed -i '' 's/account_id = "[0-9]*"/account_id = "000000000000"/' account.hcl
terragrunt --working-dir us-east-1/web plan 2>&1 | grep -i "not allowed"
# Error: AWS account ID not allowed: <your id>   ← refused before any change
cp /tmp/account.hcl.bak account.hcl
```

### Clean up (mandatory)

```bash
terragrunt run --all -- destroy
aws ec2 describe-nat-gateways --filter Name=state,Values=available --query 'NatGateways[].NatGatewayId'   # []
```

---

## Example 5 — Service catalog with explicit stacks (LocalStack)

### Goal

Stop copying unit folders. Define a "service" pattern once (queue + table + consumer role), then instantiate it for several services with a few lines.

### Catalog: unit templates

`catalog/units/sqs-queue/terragrunt.hcl`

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
  name                       = values.name
  visibility_timeout_seconds = try(values.visibility_timeout_seconds, 30)
}
```

`catalog/units/dynamodb-table/terragrunt.hcl`

```hcl
include "root" {
  path = find_in_parent_folders("root.hcl")
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source = "${get_repo_root()}/modules//dynamodb-table"
}

inputs = {
  name                   = values.name
  point_in_time_recovery = try(values.point_in_time_recovery, false)
}
```

`catalog/units/consumer-role/terragrunt.hcl`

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
  config_path = values.queue_path
  mock_outputs = {
    queue_arn = "arn:aws:sqs:us-east-1:000000000000:mock-queue"
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

dependency "table" {
  config_path = values.table_path
  mock_outputs = {
    table_arn = "arn:aws:dynamodb:us-east-1:000000000000:table/mock-table"
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

inputs = {
  name       = values.name
  queue_arns = [dependency.queue.outputs.queue_arn]
  table_arns = [dependency.table.outputs.table_arn]
}
```

### Catalog: stack template

`catalog/stacks/service/terragrunt.stack.hcl`

```hcl
unit "queue" {
  source = "${get_repo_root()}/catalog/units/sqs-queue"
  path   = "queue"
  values = {
    name = values.name
  }
}

unit "table" {
  source = "${get_repo_root()}/catalog/units/dynamodb-table"
  path   = "table"
  values = {
    name                   = values.name
    point_in_time_recovery = try(values.critical, false)
  }
}

unit "consumer_role" {
  source = "${get_repo_root()}/catalog/units/consumer-role"
  path   = "consumer-role"
  values = {
    name       = "${values.name}-consumer"
    queue_path = "../queue"
    table_path = "../table"
  }
}
```

### Live: instantiate services

`live/localstack/dev/us-east-1/services/terragrunt.stack.hcl`

```hcl
stack "payments" {
  source = "${get_repo_root()}/catalog/stacks/service"
  path   = "payments"
  values = {
    name     = "payments"
    critical = true
  }
}

stack "invoices" {
  source = "${get_repo_root()}/catalog/stacks/service"
  path   = "invoices"
  values = {
    name = "invoices"
  }
}
```

### Run

```bash
cd live/localstack/dev/us-east-1/services
terragrunt stack generate
find .terragrunt-stack -name 'terragrunt*.hcl' | sort
# .terragrunt-stack/invoices/.terragrunt-stack/consumer-role/terragrunt.hcl
# .terragrunt-stack/invoices/.terragrunt-stack/consumer-role/terragrunt.values.hcl
# … payments/…, queue/, table/
cat .terragrunt-stack/payments/.terragrunt-stack/table/terragrunt.values.hcl

terragrunt stack run plan
terragrunt stack run apply
terragrunt stack output
terragrunt stack output 'payments.queue.queue_url'
```

### Verify

```bash
aws sqs list-queues --profile ls-dev --query 'QueueUrls' | grep -E 'payments|invoices'
aws dynamodb describe-continuous-backups --table-name payments-dev --profile ls-dev \
  --query 'ContinuousBackupsDescription.PointInTimeRecoveryDescription.PointInTimeRecoveryStatus'   # ENABLED
```

### Discussion

- Adding a third service is a five-line `stack` block.
- `values` flow down two levels: the live stack → service stack → unit templates (`values.name`).
- State keys contain `.terragrunt-stack/...` — they are stable as long as the stack `path`s do not change.
- `.terragrunt-stack` is generated; it is in `.gitignore`.

### Clean up

```bash
terragrunt stack run destroy && terragrunt stack clean
```

---

## Example 6 — Testing and policy

### 6a. Module unit test with `terraform test` (no cloud needed)

`modules/s3-bucket/tests/naming.tftest.hcl`

```hcl
mock_provider "aws" {
  mock_data "aws_caller_identity" {
    defaults = {
      account_id = "123456789012"
    }
  }
}

variables {
  name = "orders-data"
  env  = "test"
}

run "bucket_name_contains_env_and_account" {
  command = plan

  assert {
    condition     = aws_s3_bucket.this.bucket == "orders-data-test-123456789012"
    error_message = "Bucket name must be <name>-<env>-<account_id>."
  }
}

run "versioning_is_off_by_default" {
  command = plan

  assert {
    condition     = length(aws_s3_bucket_versioning.this) == 0
    error_message = "Versioning must be opt-in."
  }
}

run "versioning_can_be_enabled" {
  command = plan

  variables {
    versioning = true
  }

  assert {
    condition     = length(aws_s3_bucket_versioning.this) == 1
    error_message = "versioning = true must create the versioning resource."
  }
}
```

```bash
cd modules/s3-bucket && terraform init -backend=false && terraform test
```

### 6b. Lint as a Terragrunt hook

`.tflint.hcl` at the repository root:

```hcl
config {
  call_module_type = "local"
}

plugin "terraform" {
  enabled = true
  preset  = "recommended"
}

plugin "aws" {
  enabled = true
  version = "0.45.0" # set to the latest release of tflint-ruleset-aws
  source  = "github.com/terraform-linters/tflint-ruleset-aws"
}
```

```bash
tflint --init --config "$(git rev-parse --show-toplevel)/.tflint.hcl"
cd live/localstack/dev && terragrunt run --all --feature lint=true -- plan   # uses the before_hook from Module 3, B6
```

### 6c. Policy scan of the real plans

```bash
cd live/localstack/dev
rm -rf /tmp/tg-plans
terragrunt run --all --out-dir /tmp/tg-plans --json-out-dir /tmp/tg-plans -- plan

fail=0
while IFS= read -r plan; do
  echo "== ${plan#/tmp/tg-plans/}"
  checkov -f "$plan" --framework terraform_plan --compact --quiet || fail=1
done < <(find /tmp/tg-plans -name tfplan.json)
exit $fail
```

Expect findings (for example on S3 access logging, KMS keys, SQS encryption, DynamoDB point-in-time recovery). Decide per finding: **fix the module**, or **suppress with a written justification**.

Inline `# checkov:skip=` comments live in `.tf` source and are **not visible in a JSON plan**, so for plan scanning keep suppressions in a config file at the repository root:

`.checkov.yaml`

```yaml
framework:
  - terraform_plan
compact: true
quiet: true
skip-check:
  # Each entry: ID  # why it is acceptable in this lab
  - CKV_AWS_18     # S3 access logging: out of scope for a teaching lab
  - CKV_AWS_144    # S3 cross-region replication: not needed for disposable data
```

and call `checkov -f "$plan" --config-file .checkov.yaml`. (The IDs above are examples; use the IDs your Checkov version reports.)

### 6d. Integration test against LocalStack

`scripts/it-orders.sh`

```bash
#!/usr/bin/env bash
set -euo pipefail
cd "$(git rev-parse --show-toplevel)/live/localstack/dev/us-east-1"

cleanup() { terragrunt run --all --non-interactive -- destroy >/dev/null; }
trap cleanup EXIT

terragrunt run --all --non-interactive --backend-bootstrap -- apply

BUCKET=$(terragrunt --working-dir orders-bucket output -raw bucket_name)
QURL=$(terragrunt --working-dir orders-queue output -raw queue_url)

echo "hello" | aws s3 cp - "s3://$BUCKET/it.txt" --profile ls-dev
aws s3api head-object --bucket "$BUCKET" --key it.txt --profile ls-dev >/dev/null
aws sqs send-message --queue-url "$QURL" --message-body '{"id":"1"}' --profile ls-dev >/dev/null
COUNT=$(aws sqs get-queue-attributes --queue-url "$QURL" --attribute-names ApproximateNumberOfMessages \
  --profile ls-dev --query 'Attributes.ApproximateNumberOfMessages' --output text)
[ "$COUNT" -ge 1 ] && echo "PASS" || { echo "FAIL"; exit 1; }
```

> Before running, restore Example 1's single-account `dev/account.hcl` and `target.hcl`, or adapt the profile if you kept the hub-and-spoke layout.

---

## Example 7 — CI/CD with GitHub Actions and OIDC (real AWS)

> **AWS required:** needs a real AWS account (profile `tg-lab`). Skip it while your account isn't ready and come back later. It also needs your GitHub repository.

### Goal

Pull requests get a plan of the affected sandbox units, checked by policy; merges to `main` apply, behind a GitHub Environment. No AWS keys stored in GitHub.

### Step 1 — OIDC provider and two roles (applied once from your laptop)

`modules/github-oidc/versions.tf`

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

`modules/github-oidc/variables.tf`

```hcl
variable "env" {
  description = "Environment name, passed by `live/root.hcl` to every unit. Not used in names here, because role names are fixed."
  type        = string
}

variable "github_repo" {
  description = "owner/repo"
  type        = string
}

variable "state_bucket" {
  description = "Name of the Terragrunt state bucket; the plan role may read and write it (lock files)."
  type        = string
}

variable "apply_environment" {
  description = "GitHub Environment allowed to use the apply role."
  type        = string
  default     = "sandbox"
}
```

`modules/github-oidc/main.tf`

```hcl
resource "aws_iam_openid_connect_provider" "github" {
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}

data "aws_iam_policy_document" "plan_trust" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringLike"
      variable = "token.actions.githubusercontent.com:sub"
      values = [
        "repo:${var.github_repo}:pull_request",
        "repo:${var.github_repo}:ref:refs/heads/main",
      ]
    }
  }
}

data "aws_iam_policy_document" "apply_trust" {
  statement {
    actions = ["sts:AssumeRoleWithWebIdentity"]
    principals {
      type        = "Federated"
      identifiers = [aws_iam_openid_connect_provider.github.arn]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:aud"
      values   = ["sts.amazonaws.com"]
    }
    condition {
      test     = "StringEquals"
      variable = "token.actions.githubusercontent.com:sub"
      values   = ["repo:${var.github_repo}:environment:${var.apply_environment}"]
    }
  }
}

data "aws_iam_policy_document" "state_rw" {
  statement {
    actions   = ["s3:ListBucket"]
    resources = ["arn:aws:s3:::${var.state_bucket}"]
  }
  statement {
    actions   = ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"]
    resources = ["arn:aws:s3:::${var.state_bucket}/*"]
  }
}

resource "aws_iam_role" "plan" {
  name               = "tg-lab-gha-plan"
  assume_role_policy = data.aws_iam_policy_document.plan_trust.json
}

resource "aws_iam_role_policy_attachment" "plan_readonly" {
  role       = aws_iam_role.plan.name
  policy_arn = "arn:aws:iam::aws:policy/ReadOnlyAccess"
}

resource "aws_iam_role_policy" "plan_state" {
  name   = "state-rw" # plan needs to write lock files
  role   = aws_iam_role.plan.id
  policy = data.aws_iam_policy_document.state_rw.json
}

resource "aws_iam_role" "apply" {
  name               = "tg-lab-gha-apply"
  assume_role_policy = data.aws_iam_policy_document.apply_trust.json
}

resource "aws_iam_role_policy_attachment" "apply_admin" {
  role       = aws_iam_role.apply.name
  policy_arn = "arn:aws:iam::aws:policy/AdministratorAccess" # sandbox only; scope down in real life
}
```

`modules/github-oidc/outputs.tf`

```hcl
output "plan_role_arn" {
  description = "ARN of the plan role (pull requests and main)."
  value       = aws_iam_role.plan.arn
}

output "apply_role_arn" {
  description = "ARN of the apply role (protected environment only)."
  value       = aws_iam_role.apply.arn
}
```

`modules/github-oidc/README.md`

````markdown
# github-oidc

Creates the GitHub Actions OIDC provider and two roles: a read-only **plan** role for pull requests and `main`, and an **apply** role that only the protected GitHub Environment can assume. Applied once from your laptop; CI never modifies it.

## Usage

From a Terragrunt unit:

```hcl
terraform {
  source = "${get_repo_root()}/modules//github-oidc"
}

inputs = {
  github_repo  = "<your-github-user>/tg-lab"
  state_bucket = "tg-lab-state-${include.root.locals.account_id}"
}
```

`env` is passed to every unit by `live/root.hcl`, so units do not set it.

## Requirements

- Terraform >= 1.10
- Providers: `hashicorp/aws` ~> 6.0. The provider configuration (region, credentials) is generated by the Terragrunt target, not declared here.

## Inputs

| Name | Description | Type | Default | Required |
|---|---|---|---|---|
| `env` | Environment name, passed by `live/root.hcl` to every unit. Not used in names here, because role names are fixed. | `string` | — | yes |
| `github_repo` | owner/repo | `string` | — | yes |
| `state_bucket` | Name of the Terragrunt state bucket; the plan role may read and write it (lock files). | `string` | — | yes |
| `apply_environment` | GitHub Environment allowed to use the apply role. | `string` | `"sandbox"` | no |

## Outputs

| Name | Description |
|---|---|
| `plan_role_arn` | ARN of the plan role (pull requests and main). |
| `apply_role_arn` | ARN of the apply role (protected environment only). |
````

`live/aws/sandbox/global/github-oidc/terragrunt.hcl`

```hcl
include "root" {
  path   = find_in_parent_folders("root.hcl")
  expose = true
}

include "target" {
  path = find_in_parent_folders("target.hcl")
}

terraform {
  source = "${get_repo_root()}/modules//github-oidc"
}

# The CI pipeline must never modify its own trust anchor
exclude {
  if      = get_env("CI", "") == "true"
  actions = ["all"]
}

inputs = {
  github_repo  = "<your-github-user>/tg-lab"
  state_bucket = "tg-lab-state-${include.root.locals.account_id}"
}
```

```bash
export AWS_PROFILE=tg-lab
cd live/aws/sandbox/global/github-oidc && terragrunt apply
terragrunt output -json | jq -r 'to_entries[] | "\(.key)=\(.value.value)"'
```

In GitHub: **Settings → Secrets and variables → Actions → Variables**: create `PLAN_ROLE_ARN` and `APPLY_ROLE_ARN`. **Settings → Environments**: create `sandbox` (add yourself as a required reviewer if your plan allows it).

### Step 2 — workflow

`.github/workflows/infra.yml`

```yaml
name: infra

on:
  pull_request:
    branches: [main]
  push:
    branches: [main]

permissions:
  id-token: write
  contents: read

env:
  TG_TF_PATH: terraform
  TG_NON_INTERACTIVE: "true"
  TG_PROVIDER_CACHE: "1"
  AWS_REGION: us-east-1
  WORKDIR: live/aws/sandbox

jobs:
  checks:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: jdx/mise-action@v4            # installs terraform + terragrunt from mise.toml
      - name: Format
        run: |
          terraform fmt -check -recursive modules
          terragrunt hcl fmt --check --working-dir live
      - name: Module tests
        run: |
          for d in modules/*/; do
            if [ -d "$d/tests" ]; then
              (cd "$d" && terraform init -backend=false -input=false >/dev/null && terraform test)
            fi
          done

  plan:
    if: github.event_name == 'pull_request'
    needs: checks
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
        with:
          fetch-depth: 0                    # needed for Git-based filters
      - uses: jdx/mise-action@v4
      - uses: aws-actions/configure-aws-credentials@v6
        with:
          role-to-assume: ${{ vars.PLAN_ROLE_ARN }}
          aws-region: ${{ env.AWS_REGION }}
      - name: Plan affected units
        run: |
          set -f
          if git diff --name-only origin/main...HEAD | grep -qE '^(modules/|live/root.hcl|live/region.hcl|live/aws/target.hcl|mise.toml)'; then
            SCOPE=""                                         # shared code changed → plan everything
          else
            SCOPE="--filter [origin/main...HEAD]"            # only units changed in this PR
          fi
          cd "$WORKDIR"
          terragrunt run --all $SCOPE \
            --out-dir "$RUNNER_TEMP/plans" --json-out-dir "$RUNNER_TEMP/plans" \
            --report-file "$RUNNER_TEMP/report.json" \
            -- plan -lock-timeout=5m
      - name: Policy scan
        run: |
          pipx install checkov >/dev/null
          find "$RUNNER_TEMP/plans" -name tfplan.json -print0 | \
            xargs -0 -r -n1 checkov --framework terraform_plan --compact --quiet --soft-fail -f
      - name: Summary
        if: always()
        run: |
          echo '### Terragrunt run report' >> "$GITHUB_STEP_SUMMARY"
          [ -f "$RUNNER_TEMP/report.json" ] && jq -r '.[] | "- \(.Name // .name): \(.Result // .result)"' "$RUNNER_TEMP/report.json" >> "$GITHUB_STEP_SUMMARY" || true
      - uses: actions/upload-artifact@v6
        if: always()
        with:
          name: plans
          path: |
            ${{ runner.temp }}/plans
            ${{ runner.temp }}/report.json

  apply:
    if: github.event_name == 'push' && github.ref == 'refs/heads/main'
    needs: checks
    runs-on: ubuntu-latest
    environment: sandbox
    concurrency:
      group: apply-sandbox
      cancel-in-progress: false
    steps:
      - uses: actions/checkout@v5
      - uses: jdx/mise-action@v4
      - uses: aws-actions/configure-aws-credentials@v6
        with:
          role-to-assume: ${{ vars.APPLY_ROLE_ARN }}
          aws-region: ${{ env.AWS_REGION }}
      - name: Plan and apply exactly that plan
        working-directory: ${{ env.WORKDIR }}
        run: |
          terragrunt run --all --out-dir "$RUNNER_TEMP/plans" -- plan -lock-timeout=5m
          terragrunt run --all --out-dir "$RUNNER_TEMP/plans" --report-file "$RUNNER_TEMP/report.json" -- apply
```

Notes:

- The `exclude` block in `github-oidc` uses `CI=true` (set by GitHub Actions) so the pipeline never touches its own trust anchor.
- `--filter '[origin/main...HEAD]'` only sees files inside unit folders; changes to shared files (modules, root/target files) trigger a full plan — the `if` above.
- The field names in the run report may differ between versions; inspect one report locally (`jq . report.json`) and adapt the `jq` expression.
- If you use `hashicorp/setup-terraform` instead of mise, set `terraform_wrapper: false`, otherwise its wrapper corrupts the output Terragrunt reads from dependencies.

### Step 3 — try it

```bash
git checkout -b feat/bigger-instance
sed -i '' 's/t4g.nano/t4g.micro/' modules/web-server/variables.tf modules/web-server/README.md   # or add an input in web/terragrunt.hcl
git commit -am "web: bigger instance" && git push -u origin HEAD
gh pr create --fill
gh pr checks --watch
```
