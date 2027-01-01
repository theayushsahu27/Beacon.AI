set -e

psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" --dbname "postgres" <<-EOSQL
    CREATE DATABASE user_db;
    CREATE DATABASE incident_db;
    CREATE DATABASE escalation_db;
EOSQL