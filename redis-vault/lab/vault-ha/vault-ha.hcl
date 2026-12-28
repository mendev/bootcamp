# One node of the 3-node HA cluster. node_id, api_addr and cluster_addr come from
# VAULT_RAFT_NODE_ID, VAULT_API_ADDR and VAULT_CLUSTER_ADDR (compose.yaml).
# LAB ONLY: plain HTTP.
ui            = true
disable_mlock = true

storage "raft" {
  path = "/vault/file"
  retry_join { leader_api_addr = "http://vault-1:8200" }
  retry_join { leader_api_addr = "http://vault-2:8200" }
  retry_join { leader_api_addr = "http://vault-3:8200" }
}

listener "tcp" {
  address     = "0.0.0.0:8200"
  tls_disable = true
}

# Auto-unseal with the transit engine of another Vault (vault-unsealer).
# The token comes from the VAULT_TOKEN environment variable.
seal "transit" {
  address    = "http://vault-unsealer:8200"
  key_name   = "autounseal"
  mount_path = "transit/"
}
