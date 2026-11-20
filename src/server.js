const express = require("express");
const path = require("path");

const app = express();
const PORT = 3000;

app.use(express.json());

app.use(express.static(path.join(__dirname, "../public")));

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    message: "RoomieMatch server is running!"
  });
});

app.listen(PORT, () => {
  console.log(`RoomieMatch запущено: http://localhost:${PORT}`);
});