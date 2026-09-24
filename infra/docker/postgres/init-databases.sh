#!/bin/sh
set -e
psql -v ON_ERROR_STOP=1 --username "$POSTGRES_USER" -d postgres <<-EOSQL
  SELECT 'CREATE DATABASE bank001_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'bank001_db')\gexec
  SELECT 'CREATE DATABASE bank002_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'bank002_db')\gexec
  SELECT 'CREATE DATABASE bank003_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'bank003_db')\gexec
  SELECT 'CREATE DATABASE bank004_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'bank004_db')\gexec
  SELECT 'CREATE DATABASE bank005_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'bank005_db')\gexec
  SELECT 'CREATE DATABASE cb001_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'cb001_db')\gexec
  SELECT 'CREATE DATABASE wal001_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'wal001_db')\gexec
  SELECT 'CREATE DATABASE wal002_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'wal002_db')\gexec
  SELECT 'CREATE DATABASE wal003_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'wal003_db')\gexec
  SELECT 'CREATE DATABASE wal004_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'wal004_db')\gexec
  SELECT 'CREATE DATABASE utl001_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'utl001_db')\gexec
  SELECT 'CREATE DATABASE utl002_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'utl002_db')\gexec
  SELECT 'CREATE DATABASE utl003_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'utl003_db')\gexec
  SELECT 'CREATE DATABASE utl004_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'utl004_db')\gexec
  SELECT 'CREATE DATABASE utl005_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'utl005_db')\gexec
  SELECT 'CREATE DATABASE fbr001_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'fbr001_db')\gexec
  SELECT 'CREATE DATABASE tel001_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'tel001_db')\gexec
  SELECT 'CREATE DATABASE tel002_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'tel002_db')\gexec
  SELECT 'CREATE DATABASE tel003_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'tel003_db')\gexec
  SELECT 'CREATE DATABASE tel004_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'tel004_db')\gexec
  SELECT 'CREATE DATABASE inv001_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'inv001_db')\gexec
  SELECT 'CREATE DATABASE inv002_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'inv002_db')\gexec
  SELECT 'CREATE DATABASE inv003_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'inv003_db')\gexec
  SELECT 'CREATE DATABASE inv004_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'inv004_db')\gexec
  SELECT 'CREATE DATABASE inv005_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'inv005_db')\gexec
  SELECT 'CREATE DATABASE eco001_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'eco001_db')\gexec
  SELECT 'CREATE DATABASE eco002_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'eco002_db')\gexec
  SELECT 'CREATE DATABASE eco003_db' WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'eco003_db')\gexec
EOSQL
