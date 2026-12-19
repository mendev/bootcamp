# Terragrunt — Technical Background

> **Purpose of this document.** This is the theory module of the Terragrunt course. It is written to be used as a single source for an AI notebook (Google NotebookLM) that will generate a video lecture, an audio overview and a quiz. It therefore explains concepts in full sentences, defines every term it uses, and ends with a glossary and a list of key facts. Hands-on material lives in the other modules (lab setup, how-tos, examples, drills).
>
> **Audience.** Engineers who already know Terraform well: modules, providers, state, remote backends, `plan`/`apply`, variables and outputs.
>
> **Version baseline.** Terragrunt 1.x (the stable line that began with Terragrunt 1.0 in 2026), HashiCorp Terraform 1.14 or newer as the infrastructure-as-code engine, AWS provider 6.x. Facts about versions and products are as of November 2026.

---

## 1. The problem Terragrunt solves

### 1.1 Terraform at small scale versus large scale

Terraform is excellent at describing a set of resources and reconciling real infrastructure with that description. A single Terraform configuration — one directory with `.tf` files, one state file — is called a **root module**. When a company is small, one root module per environment is often enough.

Trouble starts when the estate grows. A typical company has several AWS accounts (development, staging, production, shared services), several regions, and dozens of components per environment: networking, databases, queues, Kubernetes clusters, IAM, DNS. Teams then face a choice between two bad options:

1. **The "Terralith".** Put everything for an environment into one big root module with one state file. Every `plan` refreshes hundreds or thousands of resources, so it is slow. Every change risks touching unrelated resources, so the blast radius is large. Only one person can run at a time because the state is locked. A mistake in a small change can damage the whole environment.

2. **Many small root modules.** Split the environment into small root modules — one for the VPC, one for the database, one for the application — each with its own state. This fixes speed and blast radius, but creates three new problems:
   - **Repetition.** Every root module needs its own `backend` block, its own `provider` block, its own `required_providers`, and its own copy of common variables (region, account, tags). Ten components times four environments means forty copies of nearly identical boilerplate.
   - **Wiring.** The application needs the VPC ID and subnet IDs that the networking root module produced. Plain Terraform makes you wire this by hand with `terraform_remote_state` data sources or by copying values.
   - **Orchestration.** Deploying an environment from scratch means running `init` and `apply` in the right order across many directories. Destroying means doing it in reverse. Plain Terraform has no notion of "these forty root modules form one environment".

### 1.2 What Terragrunt is

**Terragrunt is an orchestration tool that wraps Terraform (or OpenTofu).** It does not replace Terraform and it does not provision anything itself. It reads its own configuration files, prepares a working directory, generates the boilerplate that Terraform needs, and then calls the `terraform` binary for you. It was created by Gruntwork in 2016 and has been developed in the open ever since.

Terragrunt's philosophy is simple: **many small, independently deployable units of infrastructure are better than one big one, and the tool should remove the cost of having many.** Terragrunt delivers this through four main capabilities:

1. **DRY configuration** ("Don't Repeat Yourself"). Backend configuration, provider blocks and common inputs are defined once and inherited by every unit through *includes* and *generate* blocks.
2. **Dependency wiring.** A unit can declare that it depends on another unit and read that unit's outputs directly, without `terraform_remote_state`.
3. **Orchestration.** Terragrunt can run a command across a whole tree of units, building a dependency graph (a DAG) and executing units in the correct order, in parallel where possible.
4. **Operational guard-rails.** Automatic remote-state bootstrapping, hooks, retries for flaky errors, feature flags, exclusions, filters and run reports.

### 1.3 A short history

- **2016** — Gruntwork releases Terragrunt. Its very first job was to provide state locking (using DynamoDB) at a time when Terraform did not have it natively. When Terraform 0.9 added backends with locking in 2017, Terragrunt's focus moved to keeping configuration DRY and orchestrating many modules.
- **2017–2023** — Features accumulate: `include`, `dependency` blocks with outputs, `generate` blocks, `run-all` for whole-tree operations, hooks, and the ability to deploy modules straight from the Terraform Registry.
- **August 2023** — HashiCorp changes Terraform's license from MPL 2.0 to the Business Source License (BSL). The community forks the last open version into **OpenTofu**, now governed by the Linux Foundation. Terragrunt supports both engines and, over time, made OpenTofu its default.
- **October 2024** — Gruntwork announces "The Road to Terragrunt 1.0": a redesign of the command-line interface, a new **Stacks** feature, feature flags, an `errors` block, run reports, and a promise of backwards compatibility.
- **2025** — Terragrunt Stacks becomes generally available (release 0.78, May 2025). The CLI redesign replaces commands such as `run-all` with `run --all`.
- **2026** — Release candidates for 1.0 begin early in the year; **Terragrunt 1.0** ships with a formal backwards-compatibility guarantee: configuration files that work with 1.0 should keep working for every 1.x release. Releases continue in the 1.x line (1.1, 1.2 …).

### 1.4 Terragrunt and the IaC engine: Terraform vs OpenTofu

Terragrunt orchestrates an **IaC engine** — either HashiCorp Terraform (`terraform`) or OpenTofu (`tofu`). By default Terragrunt looks for `tofu` on the `PATH`; if only `terraform` is installed it uses that. You can be explicit with the `--tf-path` flag or the `TG_TF_PATH` environment variable. **This course uses HashiCorp Terraform**, so we always set `TG_TF_PATH=terraform`.

Almost everything in Terragrunt works identically with both engines. The main exceptions are engine-specific features: for example, OpenTofu's client-side state encryption (exposed in Terragrunt through `remote_state.encryption`) is not available with Terraform. Also note that the Homebrew core formula for Terraform is frozen at an old pre-BSL version, so Terraform must be installed from HashiCorp's own tap or a version manager — a practical detail covered in the lab setup module.

---

## 2. The mental model: units and stacks

### 2.1 Unit

A **unit** is the smallest deployable thing in Terragrunt. Physically, a unit is **a directory containing a `terragrunt.hcl` file**. Logically, a unit is *one Terraform root module instance with its own state file*. Examples: "the VPC of dev in us-east-1", "the orders queue of prod", "the podinfo application in the local Kubernetes cluster".

A unit's `terragrunt.hcl` usually says four things:

1. **Where the Terraform code is** — the `terraform { source = ... }` attribute. The source can be a local path, a Git URL pinned to a tag, a Terraform Registry module (`tfr://` protocol), an OCI registry, or other go-getter URLs.
2. **What to inherit** — one or more `include` blocks that pull in shared configuration such as the backend and the provider.
3. **What it depends on** — `dependency` blocks that read outputs from other units.
4. **What values to pass** — the `inputs` map, which becomes Terraform input variables.

When you run a command in a unit, Terragrunt:

1. Parses the configuration (includes, locals, dependencies, inputs).
2. Downloads or copies the module source into a scratch directory called **`.terragrunt-cache`**.
3. Writes generated files (backend, provider, versions) into that scratch directory.
4. Ensures the backend exists (if asked to bootstrap it) and runs `terraform init` automatically when needed (**auto-init**).
5. Passes `inputs` to Terraform as `TF_VAR_<name>` environment variables.
6. Runs the requested Terraform command, for example `plan`.

The key insight is that **the Terraform module stays generic and reusable**, while all environment-specific facts (account, region, sizes, names) live in Terragrunt configuration. The module is the "what", the unit is the "where and with which values".

### 2.2 Stack

A **stack** is a collection of units managed together, for example "everything in dev" or "the orders service: its bucket, queue, table and IAM role". Terragrunt supports two kinds:

- **Implicit stack.** Any directory tree that contains units *is* a stack. If `live/dev/` contains ten unit directories, running `terragrunt run --all -- plan` inside `live/dev/` plans all ten. Nothing extra is needed; the directory structure defines the stack. This is the classic way Terragrunt has worked for years.
- **Explicit stack.** A `terragrunt.stack.hcl` file declares, as code, which units (and nested stacks) make up the stack, where their configuration comes from, and which **values** to give each one. Running `terragrunt stack generate` (or any command that needs it, such as `run --all`) **generates** the unit directories into a hidden `.terragrunt-stack` folder next to the stack file. Explicit stacks were the headline feature of the road to 1.0.

Why explicit stacks? With implicit stacks, deploying the same pattern ten times means ten copies of each `terragrunt.hcl`. With explicit stacks, the pattern is written once in a **catalog** (a library of reusable unit and stack definitions, usually in a Git repository) and each environment's stack file is a short list of "use this pattern with these values". Gruntwork has described teams removing thousands of lines of repeated configuration this way.

### 2.3 Units vs modules vs stacks — keep the layers straight

| Layer | What it is | File(s) | Owns state? |
|---|---|---|---|
| Terraform **module** | Reusable infrastructure code | `*.tf` | No |
| Terragrunt **unit** | One deployed instance of a module | `terragrunt.hcl` | Yes, exactly one state |
| Terragrunt **stack** | A group of units | a directory tree, or `terragrunt.stack.hcl` | Each unit owns its own |
| **Catalog** | A library of unit/stack templates | `catalog/units/*`, `catalog/stacks/*` | No |

A good rule: **modules are versioned code, units are deployments, stacks are groupings.**

### 2.4 Repository layout patterns

A common pattern is to keep two kinds of code:

- **Modules (or catalog) repository** — Terraform modules and Terragrunt catalog entries, released with Git tags (`v1.4.0`).
- **Live repository** — the deployed environments, organized as a hierarchy that mirrors reality, for example `live/<account>/<region>/<component>/terragrunt.hcl`.

Small teams often keep both in one repository (a monorepo), which is what this course's lab does. The hierarchy matters because Terragrunt can **walk up the directory tree** to find shared files such as `account.hcl` and `region.hcl`, so each level contributes its own facts.

---

## 3. Configuration language and evaluation

### 3.1 HCL, the same language as Terraform

Terragrunt configuration is written in HCL (HashiCorp Configuration Language), the same syntax as Terraform. A file named `terragrunt.hcl` defines a unit, a file named `terragrunt.stack.hcl` defines a stack, and **any other `.hcl` file is treated as a partial configuration meant to be included or read** — for example `root.hcl`, `account.hcl`, `region.hcl`. Terragrunt can also read JSON-serialized HCL (`terragrunt.hcl.json`).

Terragrunt configuration supports Terraform's built-in functions (such as `merge`, `lookup`, `jsonencode`) plus Terragrunt-specific functions, for example:

- `find_in_parent_folders("root.hcl")` — walk up the directory tree and return the path of the first matching file.
- `read_terragrunt_config(path, default)` — parse another HCL file and expose its `locals`, `inputs` and so on as a value; an optional default is returned if the file does not exist.
- `path_relative_to_include()` — the path of the current unit relative to the included file; widely used to give each unit a unique state key.
- `get_terragrunt_dir()`, `get_parent_terragrunt_dir()`, `get_repo_root()` — directory helpers.
- `get_env("NAME", "default")` — read environment variables.
- `run_cmd(...)` — run a shell command and use its output (powerful but should be used sparingly).
- `get_aws_account_id()`, `get_terraform_commands_that_need_locking()` and others.

### 3.2 Parsing order

Terragrunt does not evaluate a file top to bottom. It evaluates blocks in a fixed order:

1. `include` blocks
2. `locals`
3. IAM role attributes (`iam_role` and friends)
4. `dependencies`
5. `dependency` blocks (this is where outputs of other units are fetched)
6. Everything else (`inputs`, `terraform`, `generate`, `remote_state` …)
7. The included configuration, then the merge of parent and child.

Practical consequence: **you cannot use `dependency` outputs inside `locals`**, because locals are evaluated first. You *can* use locals inside `dependency` blocks.

During `run --all`, Terragrunt parses everything twice: a first, partial pass reads only includes, locals, dependency paths, `terraform` and `dependencies` blocks to build the dependency graph — *without* fetching outputs — and then each unit is parsed fully when its turn comes. This is how Terragrunt can plan a deployment order for units that have never been applied.

### 3.3 Locals and inputs

- **`locals`** are named expressions private to the file in which they are defined. They are not merged through includes; to share locals, a child must read the parent with `expose = true` or with `read_terragrunt_config`.
- **`inputs`** is a map of values passed to Terraform as variables. Inputs are merged across includes. Inputs that match no declared Terraform variable are silently ignored by Terraform, which makes it safe to pass common inputs (such as `tags`) from a root file to every unit.

---

## 4. Keeping configuration DRY

### 4.1 Includes

An `include` block merges another HCL file (the *parent*) into the current unit (the *child*):

```hcl
include "root" {
  path = find_in_parent_folders("root.hcl")
}
```

Key facts:

- Includes are **labeled**; a unit can have several (for example `include "root"` and `include "target"`). Unlabeled ("bare") includes are deprecated.
- `expose = true` makes the parent's parsed content available as `include.<label>.locals`, `include.<label>.inputs`, etc.
- `merge_strategy` controls merging: `shallow` (default — child replaces parent per top-level attribute or block), `deep` (maps and blocks are merged recursively, lists concatenated) or `no_merge` (read only, used together with `expose`).
- Includes are **one level deep**: an included file cannot itself include another file. Hierarchies are therefore built by reading files (`read_terragrunt_config`) rather than by chaining includes.
- Since 2025 the recommended name for the top-level shared file is `root.hcl`, not a `terragrunt.hcl` at the root. A `terragrunt.hcl` at the repository root would itself look like a unit, which confuses `run --all`.

### 4.2 Generating backend and provider code

Terraform requires a `backend` block and `provider` blocks in every root module, and backends cannot use variables. Terragrunt solves this with code generation:

- **`remote_state` block** — describes the backend once (for example S3 bucket, key, region, locking) and, with its `generate` attribute, writes a `backend.tf` into every unit's working directory. The state **key** is usually built from `path_relative_to_include()`, so every unit automatically gets a unique state path that mirrors its folder.
- **`generate` block** — writes any file you like, most commonly `provider.tf` (provider configuration with the right region, profile, assumed role and default tags) and `versions.tf` (`required_providers` with version pins). The `if_exists` attribute decides what to do if the module already contains that file: `overwrite`, `overwrite_terragrunt` (only overwrite files Terragrunt generated earlier), `skip` or `error`.

Because these blocks live in a shared parent file and are templated with locals read from the hierarchy, one change in the root updates every unit.

### 4.3 Remote state bootstrapping

For S3, GCS and Azure Storage backends, Terragrunt can **create the state storage for you**: the bucket, with versioning, server-side encryption, public-access blocking and a TLS-only bucket policy. In Terragrunt 1.x this is opt-in: you run `terragrunt backend bootstrap` once, or pass `--backend-bootstrap` on a run. Without it, Terragrunt assumes the backend already exists and `init` fails if it does not.

**State locking** on S3 has changed in recent years. The classic design used a DynamoDB table for locks. Terraform 1.10 introduced native S3 locking through **`use_lockfile = true`**, which uses S3 conditional writes; DynamoDB locking is now deprecated in Terraform. Terragrunt supports both and even both at once during a migration. New setups should use `use_lockfile`.

Related commands: `terragrunt backend migrate` moves a unit's state from one backend location to another (useful when you rename or move a unit folder), and `terragrunt backend delete` removes a unit's state.

---

## 5. Dependencies between units

### 5.1 The `dependency` block

```hcl
dependency "vpc" {
  config_path = "../vpc"
  mock_outputs = {
    vpc_id         = "vpc-00000000"
    public_subnets = ["subnet-00000000"]
  }
  mock_outputs_allowed_terraform_commands = ["validate", "plan"]
}

inputs = {
  vpc_id    = dependency.vpc.outputs.vpc_id
  subnet_id = dependency.vpc.outputs.public_subnets[0]
}
```

A `dependency` block does two things at once:

1. **Ordering** — it adds an edge to the dependency graph, so `run --all apply` deploys the VPC before this unit and `run --all destroy` destroys this unit before the VPC.
2. **Data flow** — it reads the target unit's Terraform outputs and exposes them as `dependency.<name>.outputs`.

Since Terragrunt 1.2, outputs are read **directly from the remote state file** by default (for S3, GCS and Azure backends), which is much faster than running `terraform output` in every dependency. A dependency can also point at a whole **stack** directory; its outputs are then grouped by unit name.

### 5.2 Mock outputs

A unit that depends on something not yet applied has no outputs to read, so `plan` would fail. **Mock outputs** are placeholder values used only when real outputs are missing, and only for the commands you allow (typically `validate` and `plan`, sometimes `init` and `destroy`). They let you plan a brand-new environment end-to-end. They are a common source of confusion: a plan built on mocks is not a real plan of the final values, and you should never allow mocks for `apply`.

The attribute `mock_outputs_merge_strategy_with_state` (`no_merge`, `shallow`, `deep_map_only`) controls what happens when a dependency has *some* outputs but not the newly added ones — useful when you add a new output to an existing module.

### 5.3 The `dependencies` block

`dependencies { paths = ["../vpc", "../dns"] }` declares **ordering only**, without reading outputs. Use it when a unit must be applied after another but needs none of its values.

### 5.4 The dependency graph (DAG)

All `dependency` and `dependencies` edges together form a **directed acyclic graph**. Terragrunt uses it to compute a **run queue**: units with no unmet dependencies run first (in parallel), then their dependents, and so on. Cycles are an error. Commands such as `terragrunt dag graph` (DOT output for Graphviz), `terragrunt list --tree --dag` and `terragrunt find --dependencies` let you inspect the graph.

---

## 6. Running Terragrunt

### 6.1 The redesigned CLI

The 1.0 CLI is organized around a few explicit commands:

| Command | Purpose |
|---|---|
| `terragrunt run -- <terraform args>` | Run any Terraform command in the current unit. Shortcuts such as `terragrunt plan` also work. The `--` separates Terragrunt flags from Terraform flags. |
| `terragrunt run --all -- <cmd>` | Run the command on every unit of the stack below the current directory, in DAG order. Replaces the old `run-all`. |
| `terragrunt run --graph -- <cmd>` | Run on the current unit and every unit that depends on it, recursively. |
| `terragrunt exec -- <program>` | Run an arbitrary program in the context of a unit (with its inputs as environment variables). |
| `terragrunt stack generate / run / output / clean` | Work with explicit stacks. |
| `terragrunt backend bootstrap / migrate / delete` | Manage state storage. |
| `terragrunt find`, `terragrunt list` | Discover units and stacks, optionally as JSON, as a tree, or with dependencies. |
| `terragrunt dag graph` | Print the dependency graph. |
| `terragrunt render` | Print the fully resolved configuration of a unit (all includes merged) — the best debugging tool. |
| `terragrunt hcl fmt`, `terragrunt hcl validate` | Format and validate Terragrunt HCL. |
| `terragrunt catalog`, `terragrunt scaffold` | Browse a module catalog and generate a new unit from a module. |
| `terragrunt info print`, `terragrunt info strict` | Show context information and the state of strict controls. |

Environment variables use the **`TG_` prefix** (for example `TG_TF_PATH`, `TG_NON_INTERACTIVE`, `TG_PARALLELISM`); older `TERRAGRUNT_` names are deprecated.

### 6.2 Important behaviors of `run --all`

- It automatically adds `-auto-approve` to `apply` and `destroy`, because units share one terminal and cannot each prompt. This is powerful and dangerous; review plans first.
- `run --all destroy` destroys in reverse dependency order and, by default, also includes dependencies of the selected units — check what is in scope before running it.
- `--parallelism N` limits concurrency (unlimited by default), which helps with API rate limits.
- With `-detailed-exitcode`, the aggregate exit code is 1 if any unit failed, 2 if any unit has changes, else 0 — useful in CI.
- `--out-dir` and `--json-out-dir` save per-unit plan files and JSON plans, enabling a "plan, review, then apply exactly that plan" workflow and policy scanning of JSON plans.
- `--report-file report.json` writes a **run report** (per-unit result, timing, reason for failure) and a summary is printed at the end of each run.

### 6.3 Filters

The `--filter` flag is a small query language that replaced a family of older `--queue-*` flags. Examples of what it can express:

- **Path:** `./prod/**`
- **Name:** `app*`
- **Attribute:** `type=unit`, `external=false`, `reading=account.hcl` (units that read a given file)
- **Negation:** `!./test/**`
- **Intersection:** `./prod/** | type=unit`
- **Union:** repeat `--filter`
- **Graph traversal:** `vpc...` (vpc and what it depends on), `...vpc` (vpc and everything that depends on it)
- **Git changes:** `[main...HEAD]` — units changed between two Git references.

The shorthand `--filter-affected` means "units affected by changes between the default branch and HEAD" and is the basis of efficient CI pipelines that only plan what a pull request touched.

---

## 7. Runtime control: hooks, errors, feature flags, excludes

### 7.1 Hooks

Inside the `terraform` block you can declare `before_hook`, `after_hook` and `error_hook` blocks. Each lists the Terraform commands it applies to and a command to execute. Typical uses: run `tflint` before `plan`, run a security scanner, print a warning before `apply` in production, notify a chat channel after `apply`. Special hook commands include `init-from-module` (after the module source is downloaded) and `read-config` (immediately after configuration is parsed). Hooks run in the module's working directory by default, and `--no-hooks` disables them.

### 7.2 The `errors` block

The `errors` block centralizes error handling:

- **`retry`** blocks list regular expressions of transient errors (API throttling, eventual consistency), the maximum attempts and the sleep interval.
- **`ignore`** blocks list errors that are known to be safe to ignore, an optional message, and optional **signals** — key/value data written to an `error-signals.json` file that a CI system can act on (for example, "safe to revert").

Ignore rules are evaluated before retry rules. Terragrunt also has built-in automatic retries for a list of well-known transient errors, which can be turned off with `--no-auto-retry`.

### 7.3 Feature flags

A `feature` block declares a named flag with a default value: `feature "nat_gateway" { default = false }`. Its value is read as `feature.nat_gateway.value` and can be overridden at runtime with `--feature nat_gateway=true` or the `TG_FEATURE` environment variable. The default can itself be computed (for example from an external flag service via `run_cmd`). Feature flags let one configuration support cheap and full modes, gradual roll-outs and per-environment behavior without editing files.

### 7.4 The `exclude` block

An `exclude` block removes a unit from runs when a condition holds: `if` (a boolean, often a feature flag), `actions` (which commands to exclude — `plan`, `apply`, `all`, `all_except_output`), `exclude_dependencies`, and `no_run` for single-unit commands. A typical use: exclude an expensive unit from routine applies unless a flag opts it in. An `exclude` condition cannot use dependency outputs, because it is evaluated while building the run queue.

### 7.5 Strict controls and experiments

**Strict controls** turn deprecation warnings into errors so you can prove a codebase is free of deprecated usage before an upgrade. **Experiments** are opt-in features that are not yet covered by the stability guarantee. Both are listed with `terragrunt info strict` and in the documentation.

---

## 8. Explicit stacks in depth

### 8.1 Anatomy of a stack file

```hcl
# live/localstack/dev/us-east-1/orders/terragrunt.stack.hcl
unit "queue" {
  source = "${get_repo_root()}/catalog/units/sqs-queue"
  path   = "queue"
  values = {
    name = "orders"
  }
}

unit "consumer_role" {
  source = "${get_repo_root()}/catalog/units/consumer-role"
  path   = "consumer-role"
  values = {
    name       = "orders-consumer"
    queue_path = "../queue"
  }
}
```

- A **`unit` block** points at a *unit template* (a directory holding a `terragrunt.hcl`) and gives it a `path` and `values`.
- A **`stack` block** points at another stack template, enabling nesting ("a service stack" inside "an environment stack").
- **Values** are written into a generated `terragrunt.values.hcl` next to the generated unit, and the unit template reads them as `values.<name>`. Values are the stack's equivalent of module inputs.
- Optional attributes: `enabled = false` (skip a component), `no_dot_terragrunt_stack = true` (generate in place, not in `.terragrunt-stack`, which allows adopting stacks without moving state), `expansion { for_each = ... }` (generate one unit per element of a collection), and `autoinclude { ... }` (inject dependencies or overrides into the generated unit at generation time).

### 8.2 Workflow

1. **Author** the stack file.
2. **Generate**: `terragrunt stack generate` writes `.terragrunt-stack/<path>/terragrunt.hcl` (+ values) for each component. Commands like `run --all` generate automatically.
3. **Run**: `terragrunt stack run plan`, or `terragrunt run --all -- plan`.
4. **Read outputs**: `terragrunt stack output` prints all units' outputs grouped by unit name.
5. **Clean**: `terragrunt stack clean` removes the generated directories.

The `.terragrunt-stack` directory is a build artifact; it is normally excluded from Git.

### 8.3 Stacks vs similarly named things

- **Terragrunt Stacks** (this section) — open-source, part of the Terragrunt CLI.
- **Terraform Stacks** — a different HashiCorp feature (configured in `.tfstack.hcl` / `.tfdeploy.hcl` files) tied to HCP Terraform. The names are similar; the products are unrelated.
- **Implicit stacks** — just a directory of units; explicit stacks generate such a directory.

---

## 9. Authentication and multi-account AWS

### 9.1 Where credentials come from

Terragrunt itself needs AWS credentials for a few things (bootstrapping state buckets, reading dependency outputs from state, functions such as `get_aws_account_id()`), and Terraform needs them to manage resources. Both use the standard AWS credential chain: environment variables, shared config profiles (`AWS_PROFILE`), IAM Identity Center (SSO) sessions, or web-identity tokens in CI.

### 9.2 Assuming roles

There are three common ways to work in another account or role:

1. **In the generated provider** — `provider "aws" { assume_role { role_arn = ... } }` plus `assume_role = { role_arn = ... }` in the S3 backend configuration. This is pure Terraform and works with any AWS-compatible endpoint, including emulators.
2. **The Terragrunt `iam_role` attribute** (or `--iam-assume-role`) — Terragrunt assumes the role and passes temporary credentials to Terraform through environment variables. Note that it happens after configuration parsing, so HCL functions that call AWS run with the original identity.
3. **`--auth-provider-cmd`** — Terragrunt runs a program you provide which prints credentials (or a role to assume) as JSON before parsing. This is the most flexible option for custom authentication.

### 9.3 The hub-and-spoke pattern

Real organizations separate workloads into many AWS accounts. A common pattern:

- A **tooling (hub) account** holds the CI identity and the central state bucket.
- Each **workload (spoke) account** — dev, staging, prod — contains a deployment role that trusts the tooling account.
- Terragrunt's hierarchy (`account.hcl` per account) supplies the account ID and role ARN; the generated provider assumes that role; the backend stays in the hub.
- A guard such as `allowed_account_ids` in the provider block makes Terraform refuse to run against the wrong account — an inexpensive and important safety net.

In this course, multi-account behavior is practiced against **LocalStack**, which emulates multiple AWS accounts on a laptop (it treats a 12-digit access key ID as the account ID). The free LocalStack plan does not enforce IAM permissions, so the lab teaches the wiring (which identity assumes which role, where state lives) rather than permission debugging.

---

## 10. Testing, policy and CI/CD

### 10.1 A layered approach

1. **Formatting and static checks** — `terraform fmt -check`, `terragrunt hcl fmt --check`, `terragrunt hcl validate`.
2. **Linting** — `tflint` catches provider-specific mistakes (invalid instance types, deprecated arguments). It can run as a `before_hook`.
3. **Module unit tests** — the native `terraform test` framework (`.tftest.hcl` files). Since Terraform 1.7, `mock_provider` lets tests run with no cloud credentials.
4. **Policy as code** — scanners such as Checkov evaluate Terraform code or JSON plans against security rules (for example "S3 buckets must block public access"). Running them on plans produced by `run --all --json-out-dir` checks the real, resolved configuration.
5. **Integration tests** — deploy into a disposable environment (LocalStack or a sandbox account), assert on the result, destroy. Terratest (a Go library by Gruntwork) is the classic framework; simple shell scripts with the AWS CLI are often enough to start.

### 10.2 CI/CD with GitHub Actions and OIDC

A sound pipeline for Terragrunt:

- **Authentication by OIDC, not stored keys.** GitHub Actions issues a short-lived OpenID Connect token; an IAM role in AWS trusts GitHub's OIDC provider for a specific repository and branch and exchanges the token for temporary credentials (`aws-actions/configure-aws-credentials`). No long-lived secrets exist anywhere.
- **Separate plan and apply identities.** Pull requests use a read-mostly "plan" role; only the `main` branch (ideally behind a protected GitHub Environment with required reviewers) can use the "apply" role.
- **Plan only what changed** with `--filter-affected` (requires the full Git history in the checkout).
- **Pin versions** of Terraform, Terragrunt and providers (`.terraform.lock.hcl` committed), and disable the `terraform_wrapper` of `hashicorp/setup-terraform`, which otherwise interferes with Terragrunt reading outputs.
- **Save artifacts**: run reports and JSON plans for review and policy checks.
- **Concurrency control**: one apply at a time per environment.

Gruntwork also sells a commercial product, **Terragrunt Scale** (pipelines, drift detection, automated updates), with a free tier launched alongside 1.0. This course uses plain GitHub Actions so that every step is visible.

---

## 11. Performance features

- **Provider Cache Server** (`--provider-cache`) — a local server that downloads each provider version once and shares it between all units, instead of each unit downloading hundreds of megabytes. Do not set `TF_PLUGIN_CACHE_DIR` together with `run --all`; it causes concurrent-access problems.
- **Content Addressable Store (CAS)** — sources are stored by content hash and linked into working directories, so the same module version is fetched once.
- **Dependency outputs from state** — reading outputs directly from the state file rather than running `terraform output`.
- **Parallelism** — controlled by `--parallelism`.
- **Partial parse cache** (experimental) — reuses parsing work for frequently included files.

---

## 12. Best practices

1. **One unit, one responsibility, one state.** Split by lifecycle and blast radius: things that change together live together; things with different owners or risk live apart.
2. **Mirror reality in the folder hierarchy** — account → region → component — and put facts in the level they belong to (`account.hcl`, `region.hcl`).
3. **Name the root file `root.hcl`**, include it from every unit, and keep it small.
4. **Generate backend and providers**; never hand-write them per unit.
5. **Pin everything**: module sources by Git tag or registry version, provider versions, Terraform and Terragrunt versions (`terraform_version_constraint`, `terragrunt_version_constraint`).
6. **Use `use_lockfile`** for S3 locking in new projects.
7. **Allow mocks only for `validate` and `plan`.**
8. **Guard accounts** with `allowed_account_ids`.
9. **Review before `run --all apply`**; prefer saved plans in CI.
10. **Keep modules generic.** If a module contains environment names, the abstraction has leaked.
11. **Use `render` and `--inputs-debug`** when a value is not what you expect.
12. **Clean up.** Destroy lab resources, empty caches (`.terragrunt-cache`, `.terragrunt-stack` are disposable), and set an AWS budget alert.

### Common pitfalls

- A `terragrunt.hcl` at the repository root being treated as a unit by `run --all`.
- Renaming or moving a unit folder changes its state key (because the key is derived from the path) — Terraform then thinks the resources are new. Use `terragrunt backend migrate` or set an explicit key.
- Forgetting that `run --all apply/destroy` auto-approves.
- Using `dependency` outputs inside `locals` (not possible due to parsing order).
- Two includes that define the same block, silently overriding each other under shallow merge.
- Installing Terraform from Homebrew core and getting an old version.
- Leaving a NAT gateway running in a personal account.

---

## 13. Terragrunt compared with alternatives

| Approach | Idea | Trade-off vs Terragrunt |
|---|---|---|
| Plain Terraform + workspaces | One configuration, multiple state "workspaces" | Same code and backend for every environment; poor fit for different accounts and component-level splitting. |
| Plain Terraform + many root modules + scripts | Hand-made orchestration | Works, but you rebuild DRY, wiring and ordering yourself. |
| Terraform Stacks (HCP Terraform) | Components and deployments managed by HCP | Tied to the HashiCorp platform. |
| Terramate | Code generation and change detection for many stacks | Similar goals, different model (generates plain Terraform). |
| Atmos | YAML-driven stack configuration | Configuration in YAML instead of HCL. |
| CDK for Terraform / Pulumi | General-purpose programming languages | Different paradigm; not a wrapper around HCL modules. |

Terragrunt's distinguishing traits are its **minimalism** (it stays a thin wrapper around unmodified Terraform modules), the **directory-as-unit model**, and **dependency outputs as a first-class feature**.

---

## 14. Glossary

- **Unit** — a directory with a `terragrunt.hcl`; one deployed instance of a module with its own state.
- **Stack** — a group of units. *Implicit*: defined by directory structure. *Explicit*: defined by `terragrunt.stack.hcl`.
- **Catalog** — a library of reusable unit and stack templates.
- **Values** — the inputs given to a unit or stack from a stack file; read as `values.<name>`.
- **Root module** — a Terraform configuration that can be initialized and applied directly; Terragrunt turns shared modules into root modules by generating backend and provider code.
- **Include** — merging a parent HCL file into a unit.
- **Expose** — making an included file's content readable via `include.<label>`.
- **Generate block** — writes a file (often `provider.tf`) into the working directory.
- **remote_state** — Terragrunt's description of the Terraform backend; can generate `backend.tf` and bootstrap the storage.
- **Bootstrap** — creating backend storage (state bucket) automatically.
- **`use_lockfile`** — native S3 state locking via conditional writes (Terraform ≥ 1.10), replacing DynamoDB.
- **Dependency** — a block that orders units and reads another unit's outputs.
- **Mock outputs** — placeholder outputs used when a dependency has not been applied yet.
- **DAG** — directed acyclic graph of units built from dependencies.
- **Run queue** — the ordered, parallelized execution plan of a `run --all`.
- **`.terragrunt-cache`** — scratch directory where Terragrunt prepares and runs each unit.
- **`.terragrunt-stack`** — directory where an explicit stack's units are generated.
- **Hook** — a command run before, after, or on error of a Terraform command.
- **Feature flag** — a named runtime toggle (`feature` block, `--feature`).
- **Exclude block** — conditionally removes a unit from runs.
- **Errors block** — retry and ignore rules for known errors.
- **Filter** — the query language for selecting units (`--filter`).
- **Run report** — machine-readable summary of a run (`--report-file`).
- **Provider Cache Server** — shared provider download cache for many units.
- **CAS** — content-addressable store for module sources.
- **Strict control** — opt-in conversion of deprecations into errors.
- **OIDC** — OpenID Connect; lets CI exchange a short-lived token for cloud credentials without stored secrets.
- **Hub-and-spoke** — multi-account pattern with a central tooling account and per-environment workload accounts.
- **LocalStack** — a local emulator of AWS APIs used for offline practice; since March 2026 it requires a (free for non-commercial use) account and auth token.

---

## 15. Key facts (summary for review)

1. Terragrunt is a thin orchestration wrapper around Terraform or OpenTofu; it never provisions resources itself.
2. Created by Gruntwork in 2016; reached 1.0 in 2026 with a backwards-compatibility guarantee for all 1.x releases.
3. By default Terragrunt runs `tofu`; set `TG_TF_PATH=terraform` (or `--tf-path`) to use HashiCorp Terraform.
4. A unit is a directory with `terragrunt.hcl`; each unit has exactly one state.
5. An implicit stack is a directory tree of units; an explicit stack is a `terragrunt.stack.hcl` that generates units into `.terragrunt-stack`.
6. `include` merges a parent file; includes are labeled and only one level deep; the recommended root file name is `root.hcl`.
7. `remote_state` + `generate` remove backend and provider boilerplate; state keys usually come from `path_relative_to_include()`.
8. Backend storage is created only when you run `terragrunt backend bootstrap` or pass `--backend-bootstrap`.
9. `use_lockfile = true` enables native S3 locking (Terraform ≥ 1.10); DynamoDB locking is deprecated.
10. `dependency` blocks provide both ordering and outputs; `dependencies` provides ordering only.
11. Mock outputs let you plan before dependencies exist; allow them only for `validate`/`plan`.
12. Locals are evaluated before dependencies, so dependency outputs cannot be used in locals.
13. `run --all` replaced `run-all`, follows the DAG, and auto-approves `apply`/`destroy`.
14. `--filter` selects units by path, name, attributes, graph relations and Git changes; `--filter-affected` = changes since the default branch.
15. Hooks (`before_hook`, `after_hook`, `error_hook`) run commands around Terraform.
16. The `errors` block defines `retry` and `ignore` rules; ignore is evaluated first.
17. Feature flags (`feature` block) are overridden with `--feature name=value` or `TG_FEATURE`.
18. `exclude` blocks remove units from runs conditionally and cannot use dependency outputs.
19. `terragrunt render` shows the fully merged configuration of a unit.
20. In CI, use OIDC roles, pin versions, disable the setup-terraform wrapper, and plan only affected units.
