import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import multer from "multer";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import { db, initDatabase } from "../database/db.js";
import { analyzeLeafImage } from "../ai/leafAnalyzer.js";

dotenv.config();
initDatabase();

const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || "plant-disease-ai-secret-key";

app.use(cors());
app.use(express.json({ limit: "10mb" }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
    if (allowed.includes(file.mimetype)) cb(null, true);
    else cb(new Error("Only JPG, PNG, and WEBP image files are allowed."));
  },
});

const isValidEmail = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ message: "Authentication token required." });
  }
  const token = authHeader.split(" ")[1];
  jwt.verify(token, JWT_SECRET, (err, decoded) => {
    if (err) return res.status(401).json({ message: "Invalid or expired token." });
    req.user = decoded;
    next();
  });
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") {
    return res.status(403).json({ message: "Admin access required." });
  }
  next();
}

// Health Check
app.get("/api/health", (_req, res) => {
  res.json({
    status: "ok",
    modules: ["frontend", "backend", "database (sqlite)", "ai (leafAnalyzer)"],
  });
});

// Authentication APIs
app.post("/api/auth/register", async (req, res, next) => {
  try {
    const { name, email, password } = req.body || {};
    if (!name || !String(name).trim() || !email || !password) {
      return res.status(400).json({ message: "Name, email, and password are required." });
    }
    const normalizedEmail = String(email).trim().toLowerCase();
    if (!isValidEmail(normalizedEmail)) {
      return res.status(400).json({ message: "Please enter a valid email address." });
    }
    if (String(password).length < 8) {
      return res.status(400).json({ message: "Password must be at least 8 characters long." });
    }

    const exists = db.prepare("SELECT id FROM users WHERE LOWER(email) = ?").get(normalizedEmail);
    if (exists) {
      return res.status(409).json({ message: "Email is already registered." });
    }

    const passwordHash = await bcrypt.hash(String(password), 10);
    const user = {
      id: `u_${Date.now()}`,
      name: String(name).trim(),
      email: normalizedEmail,
      role: "farmer",
      createdAt: new Date().toISOString(),
    };

    db.prepare("INSERT INTO users (id, name, email, password, role, createdAt) VALUES (?, ?, ?, ?, ?, ?)").run(
      user.id,
      user.name,
      user.email,
      passwordHash,
      user.role,
      user.createdAt
    );

    const token = jwt.sign(user, JWT_SECRET, { expiresIn: "24h" });
    res.status(201).json({ token, user });
  } catch (err) {
    next(err);
  }
});

app.post("/api/auth/login", async (req, res, next) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ message: "Email and password are required." });
    }

    const normalizedEmail = String(email).trim().toLowerCase();
    const row = db
      .prepare("SELECT id, name, email, password, role, createdAt FROM users WHERE LOWER(email) = ?")
      .get(normalizedEmail);

    if (!row) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    const isMatch = await bcrypt.compare(String(password), row.password);
    if (!isMatch) {
      return res.status(401).json({ message: "Invalid email or password." });
    }

    const user = {
      id: row.id,
      name: row.name,
      email: row.email,
      role: row.role,
      createdAt: row.createdAt,
    };

    const token = jwt.sign(user, JWT_SECRET, { expiresIn: "24h" });
    res.json({ token, user });
  } catch (err) {
    next(err);
  }
});

app.post("/api/auth/logout", authenticateToken, (_req, res) => {
  res.json({ message: "Logged out successfully." });
});

// User Profile APIs
app.get("/api/users/profile", authenticateToken, (req, res) => {
  const user = db
    .prepare("SELECT id, name, email, role, createdAt FROM users WHERE id = ?")
    .get(req.user.id);
  if (!user) return res.status(404).json({ message: "User not found." });
  res.json({ user });
});

app.put("/api/users/profile", authenticateToken, (req, res) => {
  const { name } = req.body || {};
  if (!name || !String(name).trim()) {
    return res.status(400).json({ message: "Name is required and cannot be empty." });
  }
  const trimmedName = String(name).trim();
  db.prepare("UPDATE users SET name = ? WHERE id = ?").run(trimmedName, req.user.id);
  const updated = db
    .prepare("SELECT id, name, email, role, createdAt FROM users WHERE id = ?")
    .get(req.user.id);
  res.json({ message: "Profile updated successfully.", user: updated });
});

// Disease Knowledge Base API
app.get("/api/diseases", (_req, res) => {
  const diseases = db.prepare("SELECT * FROM diseases").all();
  res.json({ diseases });
});

// Prediction APIs
app.post("/api/predictions", authenticateToken, upload.single("image"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ message: "Please upload a leaf image file." });

    const fallbackDiseases = db.prepare("SELECT * FROM diseases").all();
    const analysis = await analyzeLeafImage({
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      cropHint: req.body?.crop || "",
      fileName: req.file.originalname,
      fallbackDiseases,
    });

    const newPrediction = {
      id: `p_${Date.now()}`,
      userId: req.user.id,
      userName: req.user.name,
      crop: analysis.crop,
      diseaseName: analysis.diseaseName,
      confidence: analysis.confidence,
      severity: analysis.severity,
      status: "Pending Review",
      fileName: req.file.originalname,
      symptoms: analysis.symptoms,
      treatment: analysis.treatment,
      prevention: analysis.prevention,
      source: analysis.source,
      createdAt: new Date().toISOString(),
    };

    db.prepare(`
      INSERT INTO predictions (
        id, userId, userName, crop, diseaseName, confidence, severity,
        status, fileName, symptoms, treatment, prevention, source, createdAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      newPrediction.id,
      newPrediction.userId,
      newPrediction.userName,
      newPrediction.crop,
      newPrediction.diseaseName,
      newPrediction.confidence,
      newPrediction.severity,
      newPrediction.status,
      newPrediction.fileName,
      newPrediction.symptoms,
      newPrediction.treatment,
      newPrediction.prevention,
      newPrediction.source,
      newPrediction.createdAt
    );

    res.status(201).json({ prediction: newPrediction });
  } catch (err) {
    res.status(500).json({ message: err.message || "Prediction failed." });
  }
});

app.get("/api/predictions", authenticateToken, (req, res) => {
  const query =
    req.user.role === "admin"
      ? db.prepare("SELECT * FROM predictions ORDER BY createdAt DESC").all()
      : db.prepare("SELECT * FROM predictions WHERE userId = ? ORDER BY createdAt DESC").all(req.user.id);
  res.json({ predictions: query });
});

app.delete("/api/predictions/:id", authenticateToken, (req, res) => {
  const item = db.prepare("SELECT * FROM predictions WHERE id = ?").get(req.params.id);
  if (!item) return res.status(404).json({ message: "Prediction not found." });
  if (req.user.role !== "admin" && item.userId !== req.user.id) {
    return res.status(403).json({ message: "Not authorized to delete this record." });
  }
  db.prepare("DELETE FROM predictions WHERE id = ?").run(req.params.id);
  res.json({ message: "Prediction deleted successfully." });
});

// Admin APIs
app.get("/api/admin/stats", authenticateToken, requireAdmin, (_req, res) => {
  const rows = db.prepare("SELECT confidence, status FROM predictions").all();
  const totalPredictions = rows.length;
  const verifiedCount = rows.filter((p) => p.status === "Verified").length;
  const pendingCount = rows.filter((p) => p.status === "Pending Review").length;
  const totalDiseases = db.prepare("SELECT COUNT(*) AS count FROM diseases").get().count;
  const avgConfidence =
    totalPredictions > 0
      ? Number((rows.reduce((s, p) => s + Number(p.confidence || 0), 0) / totalPredictions).toFixed(2))
      : 0;

  res.json({ totalPredictions, verifiedCount, pendingCount, totalDiseases, avgConfidence });
});

app.patch("/api/admin/predictions/:id/verify", authenticateToken, requireAdmin, (req, res) => {
  const item = db.prepare("SELECT * FROM predictions WHERE id = ?").get(req.params.id);
  if (!item) return res.status(404).json({ message: "Prediction not found." });

  db.prepare("UPDATE predictions SET status = ? WHERE id = ?").run(
    req.body?.status || "Verified",
    req.params.id
  );
  const updated = db.prepare("SELECT * FROM predictions WHERE id = ?").get(req.params.id);
  res.json({ prediction: updated });
});

// 404 Handler
app.use((req, res) => {
  res.status(404).json({ message: `Route ${req.originalUrl} not found.` });
});

// Global Error Handler
app.use((err, _req, res, _next) => {
  if (err instanceof multer.MulterError && err.code === "LIMIT_FILE_SIZE") {
    return res.status(400).json({ message: "File too large. Maximum allowed size is 5MB." });
  }
  if (err instanceof SyntaxError && err.status === 400 && "body" in err) {
    return res.status(400).json({ message: "Invalid JSON payload." });
  }
  return res.status(err.status || 400).json({ message: err.message || "Bad request." });
});

app.listen(PORT, () => {
  console.log(`Backend running at http://localhost:${PORT}`);
});
