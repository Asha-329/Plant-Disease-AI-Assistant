import path from "path";
import { fileURLToPath } from "url";
import { DatabaseSync } from "node:sqlite";
import bcrypt from "bcryptjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const db = new DatabaseSync(path.join(__dirname, "plant_disease.db"));

export function initDatabase() {
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT UNIQUE NOT NULL,
      password TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'farmer',
      createdAt TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS diseases (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      crop TEXT NOT NULL,
      scientificName TEXT NOT NULL,
      severity TEXT NOT NULL,
      symptoms TEXT NOT NULL,
      treatment TEXT NOT NULL,
      prevention TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS predictions (
      id TEXT PRIMARY KEY,
      userId TEXT NOT NULL,
      userName TEXT NOT NULL,
      crop TEXT NOT NULL,
      diseaseName TEXT NOT NULL,
      confidence REAL NOT NULL,
      severity TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'Pending Review',
      fileName TEXT NOT NULL,
      symptoms TEXT NOT NULL,
      treatment TEXT NOT NULL,
      prevention TEXT NOT NULL,
      source TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      FOREIGN KEY (userId) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  if (db.prepare("SELECT COUNT(*) AS count FROM users").get().count === 0) {
    const farmerHash = bcrypt.hashSync("password123", 10);
    const adminHash = bcrypt.hashSync("admin123", 10);

    db.prepare("INSERT INTO users (id, name, email, password, role, createdAt) VALUES (?, ?, ?, ?, ?, ?)").run(
      "u1", "Arif Farmer", "farmer@example.com", farmerHash, "farmer", "2026-12-01T08:00:00.000Z"
    );
    db.prepare("INSERT INTO users (id, name, email, password, role, createdAt) VALUES (?, ?, ?, ?, ?, ?)").run(
      "u2", "Dr. Lab Admin", "admin@example.com", adminHash, "admin", "2026-12-01T08:00:00.000Z"
    );
  }

  if (db.prepare("SELECT COUNT(*) AS count FROM diseases").get().count === 0) {
    const stmt = db.prepare(`
      INSERT INTO diseases (id, name, crop, scientificName, severity, symptoms, treatment, prevention)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);
    stmt.run("d1", "Tomato Late Blight", "Tomato", "Phytophthora infestans", "High",
      "Dark water-soaked lesions on leaves and stems.",
      "Remove infected leaves and apply recommended fungicide.",
      "Avoid overhead watering and keep good air flow.");
    stmt.run("d2", "Potato Early Blight", "Potato", "Alternaria solani", "Medium",
      "Brown spots with concentric rings on older leaves.",
      "Prune affected leaves and spray fungicide.",
      "Rotate crops and maintain balanced soil nutrition.");
    stmt.run("d3", "Rice Bacterial Leaf Blight", "Rice", "Xanthomonas oryzae pv. oryzae", "High",
      "Yellowish-white streaks along leaf margins.",
      "Manage water and consult agricultural extension advice.",
      "Use resistant varieties and avoid excess nitrogen.");
    stmt.run("d4", "Healthy Leaf", "General Crop", "N/A", "None",
      "Uniform green leaf with no spots or damage.",
      "No treatment needed.",
      "Continue regular care and monitoring.");
  }

  if (db.prepare("SELECT COUNT(*) AS count FROM predictions").get().count === 0) {
    db.prepare(`
      INSERT INTO predictions (
        id, userId, userName, crop, diseaseName, confidence, severity,
        status, fileName, symptoms, treatment, prevention, source, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      "p1", "u1", "Arif Farmer", "Tomato", "Tomato Late Blight", 0.94, "High",
      "Verified", "tomato-leaf-sample.jpg",
      "Dark water-soaked lesions on leaves and stems.",
      "Remove infected leaves and apply recommended fungicide.",
      "Avoid overhead watering and keep good air flow.",
      "seeded-db", "2026-12-01T09:30:00.000Z"
    );
  }
}
