require("dotenv").config();
const TelegramBot = require("node-telegram-bot-api");
const { Client: NotionClient } = require("@notionhq/client");
const Anthropic = require("@anthropic-ai/sdk");

const bot = new TelegramBot(process.env.TELEGRAM_BOT_TOKEN, { polling: true });
const notion = new NotionClient({ auth: process.env.NOTION_API_KEY });
const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const DATABASE_ID = process.env.NOTION_DATABASE_ID;
const ALLOWED_USER_ID = process.env.ALLOWED_TELEGRAM_USER_ID
  ? parseInt(process.env.ALLOWED_TELEGRAM_USER_ID)
  : null;

// System prompt that tells Claude how to interpret messages and interact with Notion
const SYSTEM_PROMPT = `You are an intelligent assistant that helps organize information between Telegram and Notion.

When a user sends you a message, you must decide what action to take and respond with a JSON object.

Possible actions:
1. "create_page" - Create a new Notion page/entry
2. "list_pages" - List pages from Notion
3. "search_pages" - Search pages in Notion
3. "reply" - Just reply to the user without touching Notion (for greetings, questions about how to use the bot, etc.)

For "create_page", extract:
- title: short descriptive title
- type: one of "task", "note", "idea", "reminder", "event", "other"
- content: the full content/body of the page
- due_date: ISO date string if a date/time is mentioned (e.g. "2024-12-25"), otherwise null
- tags: array of relevant tags/labels (keep it to 1-3 max)
- priority: "high", "medium", or "low" based on urgency words. Default "medium".

For "list_pages", extract:
- filter_type: optional type to filter by ("task", "note", etc.) or null for all
- limit: number of pages to return (default 5, max 20)

For "search_pages", extract:
- query: the search term

For "reply", extract:
- message: your helpful reply text

Always respond with ONLY a valid JSON object, no markdown, no extra text.

Examples:

User: "remind me to call John tomorrow"
Response: {"action":"create_page","title":"Call John","type":"task","content":"Call John","due_date":"2024-12-26","tags":["reminder","call"],"priority":"medium"}

User: "idea: build a mobile app for tracking habits"
Response: {"action":"create_page","title":"Build a mobile app for tracking habits","type":"idea","content":"Build a mobile app for tracking habits","due_date":null,"tags":["idea","app","habits"],"priority":"low"}

User: "show my tasks"
Response: {"action":"list_pages","filter_type":"task","limit":5}

User: "search for meeting notes"
Response: {"action":"search_pages","query":"meeting notes"}

User: "hello"
Response: {"action":"reply","message":"Hi! Send me anything — a task, idea, note, or reminder — and I'll organize it in Notion for you. You can also ask me to list or search your pages."}`;

function isAllowed(userId) {
  if (!ALLOWED_USER_ID) return true;
  return userId === ALLOWED_USER_ID;
}

async function askClaude(userMessage) {
  const today = new Date().toISOString().split("T")[0];
  const response = await anthropic.messages.create({
    model: "claude-sonnet-4-6",
    max_tokens: 1024,
    system: SYSTEM_PROMPT + `\n\nToday's date is ${today}.`,
    messages: [{ role: "user", content: userMessage }],
  });
  const text = response.content[0].text.trim();
  return JSON.parse(text);
}

async function createNotionPage(parsed) {
  const properties = {
    Name: {
      title: [{ text: { content: parsed.title } }],
    },
    Type: {
      select: { name: parsed.type || "note" },
    },
    Priority: {
      select: { name: parsed.priority || "medium" },
    },
  };

  if (parsed.due_date) {
    properties["Due Date"] = { date: { start: parsed.due_date } };
  }

  if (parsed.tags && parsed.tags.length > 0) {
    properties["Tags"] = {
      multi_select: parsed.tags.map((tag) => ({ name: tag })),
    };
  }

  const page = await notion.pages.create({
    parent: { database_id: DATABASE_ID },
    properties,
    children: parsed.content
      ? [
          {
            object: "block",
            type: "paragraph",
            paragraph: {
              rich_text: [{ type: "text", text: { content: parsed.content } }],
            },
          },
        ]
      : [],
  });

  return page;
}

async function listNotionPages(filterType, limit = 5) {
  const filters = [];
  if (filterType) {
    filters.push({ property: "Type", select: { equals: filterType } });
  }

  const response = await notion.databases.query({
    database_id: DATABASE_ID,
    filter: filters.length > 0 ? filters[0] : undefined,
    page_size: Math.min(limit, 20),
    sorts: [{ timestamp: "created_time", direction: "descending" }],
  });

  return response.results;
}

async function searchNotionPages(query) {
  const response = await notion.search({
    query,
    filter: { property: "object", value: "page" },
    page_size: 5,
  });
  return response.results;
}

function formatPageTitle(page) {
  const titleProp =
    page.properties?.Name?.title || page.properties?.title?.title;
  if (titleProp && titleProp.length > 0) {
    return titleProp.map((t) => t.plain_text).join("");
  }
  return "Untitled";
}

function formatPagesList(pages) {
  if (pages.length === 0) return "No pages found.";
  return pages
    .map((p, i) => {
      const title = formatPageTitle(p);
      const type = p.properties?.Type?.select?.name || "";
      const date = p.created_time?.split("T")[0] || "";
      return `${i + 1}. *${title}*${type ? ` [${type}]` : ""}${date ? ` — ${date}` : ""}`;
    })
    .join("\n");
}

// Handle incoming messages
bot.on("message", async (msg) => {
  const chatId = msg.chat.id;
  const userId = msg.from.id;
  const text = msg.text;

  if (!text) return;

  if (!isAllowed(userId)) {
    return bot.sendMessage(chatId, "Sorry, you are not authorized to use this bot.");
  }

  try {
    await bot.sendChatAction(chatId, "typing");

    const parsed = await askClaude(text);

    if (parsed.action === "create_page") {
      const page = await createNotionPage(parsed);
      const emoji = {
        task: "✅",
        note: "📝",
        idea: "💡",
        reminder: "⏰",
        event: "📅",
        other: "📌",
      }[parsed.type] || "📌";

      await bot.sendMessage(
        chatId,
        `${emoji} *${parsed.title}* saved to Notion!\n\nType: ${parsed.type}${parsed.due_date ? `\nDue: ${parsed.due_date}` : ""}${parsed.tags?.length ? `\nTags: ${parsed.tags.join(", ")}` : ""}`,
        { parse_mode: "Markdown" }
      );
    } else if (parsed.action === "list_pages") {
      const pages = await listNotionPages(parsed.filter_type, parsed.limit);
      const list = formatPagesList(pages);
      await bot.sendMessage(
        chatId,
        `Here are your ${parsed.filter_type ? parsed.filter_type + "s" : "pages"}:\n\n${list}`,
        { parse_mode: "Markdown" }
      );
    } else if (parsed.action === "search_pages") {
      const pages = await searchNotionPages(parsed.query);
      const list = formatPagesList(pages);
      await bot.sendMessage(
        chatId,
        `Search results for *"${parsed.query}"*:\n\n${list}`,
        { parse_mode: "Markdown" }
      );
    } else if (parsed.action === "reply") {
      await bot.sendMessage(chatId, parsed.message);
    }
  } catch (err) {
    console.error("Error:", err);
    await bot.sendMessage(
      chatId,
      "Something went wrong. Please try again."
    );
  }
});

console.log("Bot is running...");
