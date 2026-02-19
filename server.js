require("dotenv").config();

const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const sharp = require("sharp");
const axios = require("axios");
const FormData = require("form-data");

const app = express();
const PORT = process.env.PORT || 3000;
const CLOUD_API_KEY = process.env.CLOUD_API_KEY;

// ===============================
// 🔥 Ensure uploads folder exists
// ===============================
const uploadsDir = path.join(__dirname, "uploads");

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir);
}

// ===============================
// Middlewares
// ===============================
app.use(express.static(path.join(__dirname, "public")));
app.use("/uploads", express.static(uploadsDir));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// ===============================
// Multer Setup (USE ABSOLUTE PATH)
// ===============================
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadsDir);
  },
  filename: function (req, file, cb) {
    const cleanName = file.originalname.replace(/\s+/g, "_");
    cb(null, Date.now() + "-" + cleanName);
  }
});

const upload = multer({ storage });

// ===============================
// Upload Route
// ===============================
app.post("/upload", upload.single("file"), async (req, res) => {

  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }

  const inputPath = req.file.path;
  const conversionType = req.body.conversionType;

  if (!conversionType) {
    fs.unlinkSync(inputPath);
    return res.status(400).json({ error: "Please select conversion type" });
  }

  try {

    // ===============================
    // 🖼 LOCAL IMAGE CONVERSIONS
    // ===============================

    if (conversionType === "png-jpg") {

      const outputFilename = "converted-" + Date.now() + ".jpg";
      const outputPath = path.join(uploadsDir, outputFilename);

      await sharp(inputPath).jpeg({ quality: 90 }).toFile(outputPath);
      fs.unlinkSync(inputPath);

      return res.json({ filename: outputFilename });
    }

    if (conversionType === "jpg-png") {

      const outputFilename = "converted-" + Date.now() + ".png";
      const outputPath = path.join(uploadsDir, outputFilename);

      await sharp(inputPath).png().toFile(outputPath);
      fs.unlinkSync(inputPath);

      return res.json({ filename: outputFilename });
    }

    // ===============================
    // ☁ CLOUD CONVERSIONS
    // ===============================

    const cloudMap = {
      "pdf-docx": "docx",
      "docx-pdf": "pdf",
      "pptx-pdf": "pdf",
      "pdf-pptx": "pptx",
      "mp4-gif": "gif"
    };

    if (!cloudMap[conversionType]) {
      fs.unlinkSync(inputPath);
      return res.status(400).json({ error: "Invalid conversion type" });
    }

    const outputFormat = cloudMap[conversionType];

    // 1️⃣ Create Job
    const jobResponse = await axios.post(
      "https://api.cloudconvert.com/v2/jobs",
      {
        tasks: {
          "import-file": { operation: "import/upload" },
          "convert-file": {
            operation: "convert",
            input: "import-file",
            output_format: outputFormat
          },
          "export-file": {
            operation: "export/url",
            input: "convert-file"
          }
        }
      },
      {
        headers: {
          Authorization: `Bearer ${CLOUD_API_KEY}`,
          "Content-Type": "application/json"
        }
      }
    );

    const jobId = jobResponse.data.data.id;
    const uploadTask = jobResponse.data.data.tasks.find(t => t.name === "import-file");

    // 2️⃣ Upload file correctly
    const form = new FormData();

    Object.entries(uploadTask.result.form.parameters).forEach(([key, value]) => {
      form.append(key, value);
    });

    form.append("file", fs.createReadStream(inputPath));

    await axios.post(uploadTask.result.form.url, form, {
      headers: form.getHeaders()
    });

    // 3️⃣ Wait for conversion
    let finishedJob;

    while (true) {
      const status = await axios.get(
        `https://api.cloudconvert.com/v2/jobs/${jobId}`,
        {
          headers: { Authorization: `Bearer ${CLOUD_API_KEY}` }
        }
      );

      if (status.data.data.status === "finished") {
        finishedJob = status.data.data;
        break;
      }

      if (status.data.data.status === "error") {
        throw new Error("CloudConvert job failed");
      }

      await new Promise(resolve => setTimeout(resolve, 2000));
    }

    const exportTask = finishedJob.tasks.find(t => t.name === "export-file");
    const fileUrl = exportTask.result.files[0].url;

    const outputFilename = "converted-" + Date.now() + "." + outputFormat;
    const outputPath = path.join(uploadsDir, outputFilename);

    const response = await axios.get(fileUrl, { responseType: "stream" });

    const writer = fs.createWriteStream(outputPath);
    response.data.pipe(writer);

    await new Promise((resolve, reject) => {
      writer.on("finish", resolve);
      writer.on("error", reject);
    });

    fs.unlinkSync(inputPath);

    return res.json({ filename: outputFilename });

  } catch (error) {

    console.error(error.response?.data || error.message);

    if (fs.existsSync(inputPath)) {
      fs.unlinkSync(inputPath);
    }

    return res.status(500).json({ error: "Conversion failed" });
  }
});

// ===============================
// Start Server
// ===============================
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
