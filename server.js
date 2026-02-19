const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const sharp = require("sharp");
const axios = require("axios");
const FormData = require("form-data");

const app = express();
const PORT = 3000;

// 🔐 Replace with NEW API key (regenerate yours after sharing)
const CLOUD_API_KEY = "eyJ0eXAiOiJKV1QiLCJhbGciOiJSUzI1NiJ9.eyJhdWQiOiIxIiwianRpIjoiMTc4MjNjMTZlZGRjYTRiZGE5OTc3NGYzODljODhiMmM3YWMwOTY0OTc2ZTUxYzNiMTU0NDY2MzVmNjlkNzc3ODdhZGQxMzliMjg3MGRlYjgiLCJpYXQiOjE3NzEyNjk2MDcuODk1MDM3LCJuYmYiOjE3NzEyNjk2MDcuODk1MDM4LCJleHAiOjQ5MjY5NDMyMDcuODg0OTIzLCJzdWIiOiI3NDMzOTE2NyIsInNjb3BlcyI6WyJ0YXNrLnJlYWQiLCJ0YXNrLndyaXRlIl19.ZAfbG3wmlLqh3wfmg3NpVIVgmOZs1N2iqEPiyTERda2cS9ki2Uh3IvxFQlPtN1OQegXX8If-SjYlQ8dlek1Hedx3ghTp6c_Mfkjz1lOqtFjrC7_UsuPSzk7zXlQs47wy1kgWteC-RWuBYrGlrw8EuBZaEToaAy5r57nyZV-J6IlsZdRLCqZT7mPN6cwMarJzrnzkWQ6YhUNu71RoWkxwsMtYssaRU__LA1xAbllHZDDYMI_mDqXeHbM1VffD6XHYLnvDeaLeKdBvZQ-SZqQI_gEdqqvMfYBK_CiwoghByewXZilc5TI8exa8eo46Y7Nf0nSDPIaqkFrVtiZ-_76T5mSYw75VQ-cnl7wyzBsS63Vrqbcg0Ss8NkQg7Z07HFBHXjMsKd5JWzZTY_ZFcdP-mPRBQAPrRxcGEPRIgBCT7AWHlQAVq9FZ-ouNvSXpYQC1BY_oa5xPUO3n_vNlBEAuIo8feKXPnfg8x4mj33QJvR7Co32Du0vh723AGS2wy-2HyxYroVLjzyzp8QaJ_3jh_kx_6KuE6YnXbxKpepCgEG116-F7P4zTAXhoYxisS9aFhJCELtJDfYE82ugUfsWxO7GMwKePyepCZXQmRB-bAyOxZay-zfg__YG3yedmzeK3iME_zFi6xQO2EC3iUicIVvZg27ONdsdkmnin2BjTCa4";

app.use(express.static(path.join(__dirname, "public")));
app.use("/uploads", express.static("uploads"));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, "uploads/");
  },
  filename: function (req, file, cb) {
    const cleanName = file.originalname.replace(/\s+/g, "_");
    cb(null, Date.now() + "-" + cleanName);
  }
});

const upload = multer({ storage: storage });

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
      const outputPath = path.join("uploads", outputFilename);

      await sharp(inputPath).jpeg({ quality: 90 }).toFile(outputPath);
      fs.unlinkSync(inputPath);

      return res.json({ filename: outputFilename });
    }

    if (conversionType === "jpg-png") {

      const outputFilename = "converted-" + Date.now() + ".png";
      const outputPath = path.join("uploads", outputFilename);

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

    // 1️⃣ Create CloudConvert Job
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

    // 2️⃣ Upload File Properly
    const form = new FormData();

    Object.entries(uploadTask.result.form.parameters).forEach(([key, value]) => {
      form.append(key, value);
    });

    form.append("file", fs.createReadStream(inputPath));

    await axios.post(uploadTask.result.form.url, form, {
      headers: form.getHeaders()
    });

    // 3️⃣ Wait For Completion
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
    const outputPath = path.join("uploads", outputFilename);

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
    if (fs.existsSync(inputPath)) fs.unlinkSync(inputPath);
    return res.status(500).json({ error: "Conversion failed" });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
