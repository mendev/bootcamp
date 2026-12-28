# Vault Agent: logs in with AppRole, renders the Redis password into a file,
# and proxies API calls for the app, adding its own token.
pid_file = "/tmp/agent.pid"

vault {
  address = "http://vault:8200"
}

auto_auth {
  method "approle" {
    config = {
      role_id_file_path                   = "/secrets/role-id"
      secret_id_file_path                 = "/secrets/secret-id"
      remove_secret_id_file_after_reading = false
    }
  }
  sink "file" {
    config = {
      path = "/rendered/.vault-token"
    }
  }
}

cache {}

api_proxy {
  use_auto_auth_token = true
}

listener "tcp" {
  address     = "0.0.0.0:8100"
  tls_disable = true   # LAB ONLY
}

template_config {
  static_secret_render_interval = "30s"
}

template {
  destination = "/rendered/redis-password"
  contents    = "{{ with secret \"secret/data/shop/redis\" }}{{ .Data.data.password }}{{ end }}"
  perms       = "0644"   # LAB ONLY: readable by the app container's user
}
