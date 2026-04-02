import express from "express";
import { createServer as createViteServer } from "vite";
import path from "path";
import Database from "better-sqlite3";
import multer from "multer";
import cors from "cors";

const db = new Database(":memory:"); // Volatile on restart as requested

// Initialize database
db.exec(`
  CREATE TABLE IF NOT EXISTS images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    data TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )
`);

async function startServer() {
  const app = express();
  const PORT = 3000;

  app.use(cors());
  app.use(express.json({ limit: '10mb' }));

  // API Routes
  app.post("/api/image", (req, res) => {
    const { data } = req.body;
    if (!data) return res.status(400).json({ error: "No image data provided" });
    
    // Clear old images
    db.prepare("DELETE FROM images").run();
    
    const info = db.prepare("INSERT INTO images (data) VALUES (?)").run(data);
    res.json({ id: info.lastInsertRowid });
  });

  app.get("/api/image", (req, res) => {
    const row = db.prepare("SELECT data FROM images ORDER BY created_at DESC LIMIT 1").get() as { data: string } | undefined;
    if (!row) return res.status(404).json({ error: "No image found" });
    res.json({ data: row.data });
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
