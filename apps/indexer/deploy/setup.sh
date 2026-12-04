#!/usr/bin/env bash
# Run once on a fresh Ubuntu server (Oracle Always Free, ARM), as the default user:
#   bash setup.sh relay.cipherlabs.trade
# Installs Node 22 and Caddy, runs the relay as a service that restarts by
# itself, and puts HTTPS in front of it. The Helius key is NOT in this file:
# it goes in /etc/cipher-relay.env, written separately and readable by root only.
set -euo pipefail
DOMAIN="${1:?usage: setup.sh <domain>}"

sudo apt-get update -y
sudo apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https

# Node 22 (the relay runs TypeScript directly with --experimental-strip-types)
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs

# Caddy: HTTPS certificates by itself, renewed by itself
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | sudo gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt-get update -y && sudo apt-get install -y caddy

# Oracle's Ubuntu image blocks everything but SSH in iptables, on top of the
# cloud firewall. Open 80 and 443 here too, and keep it across reboots.
# Insert ABOVE the image's catch-all REJECT; a rule below it never matches.
REJECT_AT=$(sudo iptables -L INPUT --line-numbers -n | awk '$2=="REJECT"{print $1; exit}')
sudo iptables -I INPUT "${REJECT_AT:-1}" -m state --state NEW -p tcp --dport 443 -j ACCEPT
sudo iptables -I INPUT "${REJECT_AT:-1}" -m state --state NEW -p tcp --dport 80 -j ACCEPT
sudo DEBIAN_FRONTEND=noninteractive apt-get install -y iptables-persistent
sudo netfilter-persistent save

sudo mkdir -p /opt/cipher-relay
sudo chown "$USER" /opt/cipher-relay

sudo tee /etc/systemd/system/cipher-relay.service >/dev/null <<UNIT
[Unit]
Description=cipher price relay
After=network-online.target
Wants=network-online.target
# Never stop trying: the default gives up after 5 restarts in 10s.
StartLimitIntervalSec=0

[Service]
User=$USER
WorkingDirectory=/opt/cipher-relay
EnvironmentFile=/etc/cipher-relay.env
Environment=PORT=8787
ExecStart=/usr/bin/node --max-old-space-size=400 --experimental-strip-types src/relay.ts
Restart=always
RestartSec=2
# A leak restarts the relay before it can starve the box (1 GB + 2 GB swap).
MemoryMax=700M
# The relay saves its board on SIGTERM; give it a moment, then stop it.
TimeoutStopSec=10

[Install]
WantedBy=multi-user.target
UNIT

sudo tee /etc/caddy/Caddyfile >/dev/null <<CADDY
$DOMAIN {
  reverse_proxy 127.0.0.1:8787 {
    flush_interval -1
  }
}
CADDY

sudo systemctl daemon-reload
sudo systemctl enable cipher-relay caddy
echo "setup done; copy src/ to /opt/cipher-relay, write /etc/cipher-relay.env, then: sudo systemctl restart cipher-relay caddy"
