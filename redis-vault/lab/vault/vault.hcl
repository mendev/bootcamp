# Single Vault server with integrated (Raft) storage and Shamir unseal.
# LAB ONLY: plain HTTP. Production uses TLS on every listener.
ui            = true
disable_mlock = true   # containers: no swap-locking; disable swap on real hosts

storage "raft" {
  path    = "/vault/file"
  node_id = "vault"
}

listener "tcp" {
  address     = "0.0.0.0:8200"
  tls_disable = true
}

api_addr     = "http://vault:8200"
cluster_addr = "http://vault:8201"
