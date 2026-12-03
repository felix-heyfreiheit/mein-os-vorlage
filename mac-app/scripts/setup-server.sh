#!/bin/bash
# Einmalig: Ordner für Mac-Updates auf dem Server anlegen. Den nginx-Eintrag „location /mac/“ bringt
# deploy/nginx-mein-os.conf schon mit (bei älterer nginx-Datei dort nachtragen).
set -euo pipefail
[ -f "$HOME/.config/secrets/mein-os.env" ] && set -a && . "$HOME/.config/secrets/mein-os.env" && set +a
: "${MEIN_OS_SERVER:?MEIN_OS_SERVER fehlt in ~/.config/secrets/mein-os.env}"
ssh -o ConnectTimeout=15 "root@$MEIN_OS_SERVER" 'mkdir -p /var/www/mein-os-mac && chmod 755 /var/www/mein-os-mac && grep -q "location /mac/" /etc/nginx/sites-available/mein-os && echo "Ordner und nginx ok" || echo "Ordner ok. In /etc/nginx/sites-available/mein-os fehlt noch location /mac/ (Vorlage deploy/nginx-mein-os.conf)."'
