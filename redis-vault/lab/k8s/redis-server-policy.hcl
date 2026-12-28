# The Redis server reads its admin password. The app password comes from shop/redis.
path "secret/data/shop/redis-admin" {
  capabilities = ["read"]
}
path "secret/data/shop/redis" {
  capabilities = ["read"]
}
