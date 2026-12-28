# The Shop API: its Redis credentials and the PII encryption key. Nothing else.
path "secret/data/shop/redis" {
  capabilities = ["read"]
}
path "transit/encrypt/shop-pii" {
  capabilities = ["update"]
}
path "transit/decrypt/shop-pii" {
  capabilities = ["update"]
}
