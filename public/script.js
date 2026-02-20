const uploadArea = document.getElementById("uploadArea");
const fileInput = document.getElementById("fileInput");
const convertBtn = document.getElementById("convertBtn"); // IMPORTANT: use ID
const progressFill = document.getElementById("progressFill");
const progressText = document.getElementById("progressText");
const successSection = document.querySelector(".success");
const downloadBtn = document.querySelector(".btn-sm");

let selectedFile = null;

// Hide success at start
successSection.style.display = "none";

// Open file picker
uploadArea.addEventListener("click", () => {
    fileInput.click();
});

// Store selected file (no upload yet)
fileInput.addEventListener("change", () => {
    if (fileInput.files.length > 0) {
        selectedFile = fileInput.files[0];

        // Show file name inside upload area
        const title = uploadArea.querySelector(".title");
        const sub = uploadArea.querySelector(".sub");

        title.textContent = selectedFile.name;
        sub.textContent = "File ready to convert";
    }
});

// Convert button click
convertBtn.addEventListener("click", async () => {

    if (!selectedFile) {
        alert("Please select a file first!");
        return;
    }

    const conversionType = document.getElementById("conversionType").value;

    if (!conversionType) {
        alert("Please select conversion type!");
        return;
    }

    const formData = new FormData();
    formData.append("file", selectedFile);
    formData.append("conversionType", conversionType);

    // Reset UI
    progressFill.style.width = "0%";
    progressText.textContent = "0%";
    successSection.style.display = "none";

    let progress = 0;

    // Fake progress animation (stops at 90%)
   const interval = setInterval(() => {
    if (progress < 90) {
        progress += 5;
        progressFill.style.width = progress + "%";
        progressText.textContent = progress + "%";
    }
}, 200);


    try {
        const response = await fetch("/upload", {
            method: "POST",
            body: formData
        });

        const result = await response.json();

        if (!response.ok || !result.filename) {
            alert(result.error || "Conversion failed");
            return;
        }

        // Complete progress to 100%
        clearInterval(interval);
        progressFill.style.width = "100%";
        progressText.textContent = "100%";

        // Show success section
        successSection.style.display = "flex";

        // Store filename for download
        downloadBtn.dataset.filename = result.filename;

    } catch (error) {
        console.error("Upload failed:", error);
        alert("Something went wrong!");
    }
});

// Download button click
downloadBtn.addEventListener("click", () => {

    const filename = downloadBtn.dataset.filename;

    if (!filename) {
        alert("No file available to download!");
        return;
    }

    const link = document.createElement("a");
    link.href = "/uploads/" + filename;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
});
