# Developers: their own secrets under shop/dev/, listing, and encrypt-only Transit.
path "secret/data/shop/dev/*" {
  capabilities = ["create", "read", "update", "patch", "delete"]
}
path "secret/metadata/shop/*" {
  capabilities = ["list", "read"]
}
path "transit/encrypt/shop-pii" {
  capabilities = ["update"]
}
