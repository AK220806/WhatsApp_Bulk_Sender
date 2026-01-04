const express = require("express");
const fileUpload = require("express-fileupload");
const puppeteer = require("puppeteer");
const XLSX = require("xlsx");
const fs = require("fs");
const path = require("path");

const app = express();

app.use(express.static(__dirname));
app.use(fileUpload());
app.use(express.urlencoded({ extended: true }));

// Serve frontend
app.get("/", (req, res) => {
    res.sendFile(path.join(__dirname, "index.html"));
});

// Upload handler
app.post("/upload", async (req, res) => {
    if (!req.files || !req.files.excelFile) {
        return res.status(400).send("❌ Excel file required");
    }

    if (!fs.existsSync("uploads")) fs.mkdirSync("uploads");

    const excelPath = path.join(__dirname, "uploads", "contacts.xlsx");
    const mediaPath = req.files.mediaFile
        ? path.join(__dirname, "uploads", req.files.mediaFile.name)
        : null;

    await req.files.excelFile.mv(excelPath);
    if (req.files.mediaFile) await req.files.mediaFile.mv(mediaPath);

    const message = req.body.message || "";

    res.send("✅ Messages are being sent… Scan QR if needed");

    sendMessages(excelPath, message, mediaPath);
});

// MAIN FUNCTION
async function sendMessages(excelPath, message, mediaPath) {
    const workbook = XLSX.readFile(excelPath);
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const data = XLSX.utils.sheet_to_json(sheet);

    if (!data.length || !data[0].Phone) {
        console.log("❌ Excel must contain Phone column");
        return;
    }

    console.log("🚀 Launching Chrome...");

    const browser = await puppeteer.launch({
        headless: false,
        defaultViewport: null,
        args: ["--start-maximized"],
        userDataDir: path.join(__dirname, "whatsapp-session"),

    });

    const page = await browser.newPage();

    console.log("📡 Opening WhatsApp Web...");
    await page.goto("https://web.whatsapp.com", { timeout: 0 });

    console.log("⏳ Scan QR Code if not logged in...");

    // WAIT UNTIL LOGIN COMPLETE
    await page.waitForSelector("div[role='textbox']", { timeout: 0 });
    console.log("✅ Logged in!");

    for (const row of data) {
        let number = row.Phone.toString().replace(/\D/g, "");
        if (!number.startsWith("91")) number = "91" + number;

        console.log(`➡ Sending to ${number}`);

        try {
            await page.goto(
                `https://web.whatsapp.com/send?phone=${number}&app_absent=0`,
                { timeout: 0 }
            );

            // Wait for chat input
            const inputBox = await page.waitForSelector(
                'footer div[contenteditable="true"]',
                { timeout: 60000 }
            );

            await inputBox.click();

            // SEND MEDIA FIRST
            if (mediaPath) {
                await page.click('span[data-icon="clip"]');

                const fileInput = await page.waitForSelector(
                    'input[type="file"]'
                );

                await fileInput.uploadFile(mediaPath);

                // wait preview
                await page.waitForSelector('span[data-icon="send"]', {
                    timeout: 60000
                });

                await page.click('span[data-icon="send"]');
                await new Promise(r => setTimeout(r, 3000));
            }

            // SEND TEXT
            if (message) {
                await page.keyboard.type(message, { delay: 30 });
                await page.keyboard.press("Enter");
            }

            console.log(`✔ Sent to ${number}`);
        } catch (err) {
            console.log(`❌ Failed to send to ${number}`);
        }

        // Ban-safe delay
        await new Promise(r => setTimeout(r, 5000));
    }

    console.log("🎉 ALL MESSAGES COMPLETED");
}

app.listen(3000, async () => {
    const { default: open } = await import("open");
    const url = "http://localhost:3000";
    console.log(`🚀 Server running at ${url}`);
    await open(url);
});
