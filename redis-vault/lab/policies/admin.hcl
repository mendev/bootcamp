# Lab administrator: auth methods, policies, mounts, secrets, audit, Raft, keys.
path "sys/auth"            { capabilities = ["read"] }
path "sys/auth/*"          { capabilities = ["create", "read", "update", "delete", "sudo"] }
path "sys/mounts"          { capabilities = ["read"] }
path "sys/mounts/*"        { capabilities = ["create", "read", "update", "delete", "list", "sudo"] }
path "sys/policies/acl"    { capabilities = ["list"] }
path "sys/policies/acl/*"  { capabilities = ["create", "read", "update", "delete", "list"] }
path "sys/audit*"          { capabilities = ["create", "read", "update", "delete", "list", "sudo"] }
path "sys/health"          { capabilities = ["read", "sudo"] }
path "sys/leases/*"        { capabilities = ["create", "read", "update", "delete", "list", "sudo"] }
path "sys/storage/raft/*"  { capabilities = ["create", "read", "update", "delete", "list", "sudo"] }
path "sys/rotate"          { capabilities = ["update", "sudo"] }
path "sys/key-status"      { capabilities = ["read"] }
path "sys/metrics"         { capabilities = ["read"] }
path "auth/*"              { capabilities = ["create", "read", "update", "delete", "list", "sudo"] }
path "secret/*"            { capabilities = ["create", "read", "update", "patch", "delete", "list"] }
path "transit/*"           { capabilities = ["create", "read", "update", "delete", "list"] }
path "pki*"                { capabilities = ["create", "read", "update", "delete", "list", "sudo"] }
