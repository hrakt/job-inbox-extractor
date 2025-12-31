// export-last-month.js
import "dotenv/config";
import { ImapFlow } from "imapflow";
import { writeFile } from "node:fs/promises";

// simple CSV escape helper
function csvEscape(value) {
    if (value === null || value === undefined) return "";
    const str = String(value);
    if (str.includes('"') || str.includes(",") || str.includes("\n")) {
        return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
}

async function main() {
    const {
        IMAP_USER,
        IMAP_PASS,
        IMAP_HOST = "mail.privateemail.com",
        IMAP_PORT = "993",
    } = process.env;

    if (!IMAP_USER || !IMAP_PASS) {
        console.error(
            "❌ Missing IMAP_USER or IMAP_PASS. Set them in .env or the environment."
        );
        process.exitCode = 1;
        return;
    }

    const client = new ImapFlow({
        host: IMAP_HOST,
        port: Number(IMAP_PORT),
        secure: true,
        logger: false,
        auth: { user: IMAP_USER, pass: IMAP_PASS },
    });

    try {
        await client.connect();
        console.log("✅ Connected to IMAP and logged in!");

        const mailbox = await client.mailboxOpen("INBOX");
        console.log(`📬 INBOX opened. Total messages: ${mailbox.exists}`);

        // --- date window: last 30 days ---
        const now = new Date();
        const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
        console.log(`📅 Fetching emails since: ${since.toISOString().slice(0, 10)}`);

        // search for messages since that date
        const sequence = await client.search({ since });
        console.log(`🔎 Found ${sequence.length} messages in the last 30 days.`);

        if (sequence.length === 0) {
            console.log("No messages in that period.");
            await client.logout();
            return;
        }

        // header row
        const rows = [
            [
                "date",
                "from_name",
                "from_email",
                "subject",
                "looks_like_job_application",
            ],
        ];

        // basic keyword heuristics for job applications (subject only for now)
        const jobKeywords = [
            "thank you for applying",
            "thank you for your application",
            "your application was sent",
            "your application to",
            "we've received your resume",
            "we received your application",
            "application received",
            "application submitted",
            "we're reviewing your application",
            "we are reviewing your application",
            "job application",
            "has applied for",
            "candidate profile",
        ];

        // fetch metadata for each matching message
        for await (const msg of client.fetch(sequence, { envelope: true })) {
            const env = msg.envelope;

            const date = env.date instanceof Date ? env.date.toISOString() : "";
            const subject = env.subject || "";

            let fromName = "";
            let fromEmail = "";
            if (env.from && env.from.length > 0) {
                const addr = env.from[0];
                fromName = addr.name || "";
                fromEmail = addr.address || "";
            }

            const lowerSubject = subject.toLowerCase();
            const looksLikeJobApp = jobKeywords.some((kw) =>
                lowerSubject.includes(kw)
            )
                ? "yes"
                : "no";

            rows.push([date, fromName, fromEmail, subject, looksLikeJobApp]);
        }

        // build CSV
        const csvLines = rows
            .map((row) => row.map((cell) => csvEscape(cell)).join(","))
            .join("\n");

        const filename = "emails_last_30_days.csv";
        await writeFile(filename, csvLines, "utf8");

        console.log(`\n✅ Export complete. Saved to ./${filename}`);
        console.log(
            "You can open this in Excel / Google Sheets and filter by the looks_like_job_application column."
        );
    } catch (err) {
        console.error("❌ Error during export:", err);
    } finally {
        try {
            await client.logout();
            console.log("👋 Logged out.");
        } catch (e) {
            // ignore
        }
    }
}

main();
