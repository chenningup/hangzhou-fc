-- 本地 MySQL 建库建表，与云端 hangzhou-fc 服务结构一致
CREATE DATABASE IF NOT EXISTS hangzhou_fc DEFAULT CHARACTER SET utf8mb4;
USE hangzhou_fc;

CREATE TABLE IF NOT EXISTS new_house_available (
  id INT AUTO_INCREMENT PRIMARY KEY,
  region VARCHAR(20) NOT NULL,
  total_houses INT,
  total_area DECIMAL(20,2),
  residential_houses INT,
  residential_area DECIMAL(20,2),
  record_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_date_region (record_date, region)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS new_house_presell (
  id INT AUTO_INCREMENT PRIMARY KEY,
  region VARCHAR(20) NOT NULL,
  period VARCHAR(10) NOT NULL,
  presell_houses INT,
  presell_area DECIMAL(20,2),
  record_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_date_region_period (record_date, region, period)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS new_house_deal_region (
  id INT AUTO_INCREMENT PRIMARY KEY,
  region VARCHAR(20) NOT NULL,
  deal_houses INT,
  deal_area DECIMAL(20,2),
  residential_deal_houses INT,
  residential_deal_area DECIMAL(20,2),
  record_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_date_region (record_date, region)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS second_house_deal_region (
  id INT AUTO_INCREMENT PRIMARY KEY,
  region VARCHAR(20) NOT NULL,
  deal_houses INT,
  deal_area DECIMAL(20,2),
  residential_deal_houses INT,
  residential_deal_area DECIMAL(20,2),
  record_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_date_region (record_date, region)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS deal_type (
  id INT AUTO_INCREMENT PRIMARY KEY,
  deal_type VARCHAR(20) NOT NULL,
  deal_houses INT,
  deal_area DECIMAL(20,2),
  record_date DATE NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uk_date_type (record_date, deal_type)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

SHOW TABLES;
