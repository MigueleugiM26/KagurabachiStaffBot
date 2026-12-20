require("dotenv").config();
const path = require("path");
const {
  Client,
  GatewayIntentBits,
  AuditLogEvent,
  EmbedBuilder,
  Colors,
  REST,
  Routes,
  SlashCommandBuilder,
  PermissionFlagsBits,
} = require("discord.js");
const express = require("express");
const {
  joinVoiceChannel,
  VoiceConnectionStatus,
  entersState,
  createAudioPlayer,
  createAudioResource,
  AudioPlayerStatus,
  StreamType,
  NoSubscriberBehavior,
} = require("@discordjs/voice");

// ── Join command constants ─────────────────────────────────────────────────────
const JOIN_GUILD_ID = "1210305827148144701";
const JOIN_CHANNEL_ID = "1480294501292577050";

// ── Utils ──────────────────────────────────────────────────────────────────────
const {
  getAllGuildConfigs,
  getGuildConfig,
  getReportsChannelId,
  hasTierAccess,
} = require("./utils/config");
const { findOrCreateThread } = require("./utils/threads");
const { formatDuration } = require("./utils/format");
const { buildEmbed, parseSapphireReason } = require("./utils/helpers");
const { buildHelpPayload } = require("./utils/help");
const { executeReports } = require("./utils/reports");
const { initMangaSchedulers } = require("./utils/manga-scheduler");
const cron = require("node-cron");

// ── Commands ───────────────────────────────────────────────────────────────────
const {
  executeCrossMute,
  executeCrossUnmute,
  executeCrossBan,
  executeCrossUnban,
  executeCrossKick,
  executeCrossCheck,
} = require("./commands/cross");
const {
  handleAppealButton,
  handleAppealSubmission,
} = require("./commands/appeals");
const {
  executeCreateBoosterRole,
  executeEditBoosterColor,
  executeBoosterRoleImage,
  executeDeleteBoosterRole,
  executeClaimBoosterRole,
  handleBoostLost,
  executeAuditBoosterRoles,
  executePruneBoosterRoles,
} = require("./commands/booster");
const {
  executeCreatePremiumRole,
  executeEditPremiumColor,
  executePremiumRoleImage,
  executeDeletePremiumRole,
  executeClaimPremiumRole,
  runPremiumRotation,
} = require("./commands/premium");
const { executePurgeAll } = require("./commands/purge");
const {
  executeDecorateChristmas,
  executeUndecorateChristmas,
  handleChristmasButton,
} = require("./commands/christmas");
const { executeTransferEmotes } = require("./commands/transferemotes");
const { executeDownloadEmotes } = require("./commands/downloademotes");

// ─── CLIENT ───────────────────────────────────────────────────────────────────

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildModeration,
    // GatewayIntentBits.GuildMessages,  // ← disabled: no longer reading message content
    // GatewayIntentBits.MessageContent, // ← disabled: MCI removed, prefix commands commented out below
    GatewayIntentBits.GuildVoiceStates,
  ],
});

// CROSS_PREFIX and pendingData were used by the messageCreate prefix handler,
// which has been disabled pending MessageContent Intent approval.
// const CROSS_PREFIX = process.env.CROSS_PREFIX || "&";
// const pendingData = new Map();
const CROSS_PREFIX = process.env.CROSS_PREFIX || "&"; // kept for slash command error messages only
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET || "changeme";
const crossActionInProgress = new Set();

// ─── SLASH COMMAND DEFINITIONS ────────────────────────────────────────────────

const crossCommands = [
  /*
  new SlashCommandBuilder()
    .setName("testlock")
    .setDescription("[TEMP] Send s!lock and purge the current channel (tier 3)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

  new SlashCommandBuilder()
    .setName("testunlock")
    .setDescription("[TEMP] Unlock the current channel (tier 3)")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),
  */

  new SlashCommandBuilder()
    .setName("crossmute")
    .setDescription("Mute a user in ALL servers the bot is in")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addStringOption((o) =>
      o.setName("userid").setDescription("User ID to mute").setRequired(true),
    )
    .addStringOption((o) =>
      o
        .setName("duration")
        .setDescription("Duration (e.g. 10m, 1h, 7d)")
        .setRequired(true),
    )
    .addStringOption((o) =>
      o.setName("reason").setDescription("Reason").setRequired(false),
    )
    .addAttachmentOption((o) =>
      o.setName("image").setDescription("Optional image").setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("crossunmute")
    .setDescription("Unmute a user in ALL servers the bot is in")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addStringOption((o) =>
      o.setName("userid").setDescription("User ID to unmute").setRequired(true),
    )
    .addStringOption((o) =>
      o.setName("reason").setDescription("Reason").setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("crossban")
    .setDescription("Ban a user in ALL servers the bot is in")
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addStringOption((o) =>
      o.setName("userid").setDescription("User ID to ban").setRequired(true),
    )
    .addStringOption((o) =>
      o.setName("reason").setDescription("Reason").setRequired(false),
    )
    .addAttachmentOption((o) =>
      o.setName("image").setDescription("Optional image").setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("crossunban")
    .setDescription("Unban a user in ALL servers the bot is in")
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .addStringOption((o) =>
      o.setName("userid").setDescription("User ID to unban").setRequired(true),
    )
    .addStringOption((o) =>
      o.setName("reason").setDescription("Reason").setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("crosskick")
    .setDescription("Kick a user from ALL servers the bot is in")
    .setDefaultMemberPermissions(PermissionFlagsBits.KickMembers)
    .addStringOption((o) =>
      o.setName("userid").setDescription("User ID to kick").setRequired(true),
    )
    .addStringOption((o) =>
      o.setName("reason").setDescription("Reason").setRequired(false),
    )
    .addAttachmentOption((o) =>
      o.setName("image").setDescription("Optional image").setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("crosscheck")
    .setDescription("Check a user's presence and info across all servers")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addStringOption((o) =>
      o.setName("userid").setDescription("User ID to check").setRequired(true),
    ),

  new SlashCommandBuilder()
    .setName("reports")
    .setDescription("Show all logged mod actions for a user")
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .addStringOption((o) =>
      o
        .setName("userid")
        .setDescription("User ID to look up")
        .setRequired(true),
    )
    .addBooleanOption((o) =>
      o
        .setName("full")
        .setDescription("Include all connected servers (default: true)")
        .setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("mangacheck")
    .setDescription("Manually check for a new chapter and post if found")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages),

  new SlashCommandBuilder()
    .setName("help")
    .setDescription("Show all commands or details about a specific one")
    .addStringOption((o) =>
      o
        .setName("command")
        .setDescription("Command name to look up (optional)")
        .setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("contact")
    .setDescription(
      "Get the bot owner's contact for questions or issues about the bot",
    ),

  new SlashCommandBuilder()
    .setName("policy")
    .setDescription(
      "Get the links to the bot's Terms of Service and Privacy Policy",
    ),

  new SlashCommandBuilder()
    .setName("serverlist")
    .setDescription("Show all servers this bot is currently in"),

  new SlashCommandBuilder()
    .setName("archive")
    .setDescription(
      "Download a custom emoji or sticker and post it as an image",
    )
    .addStringOption((o) =>
      o
        .setName("input")
        .setDescription(
          "Paste a custom emoji (e.g. <:name:id>) or a sticker ID",
        )
        .setRequired(true),
    ),

  new SlashCommandBuilder()
    .setName("downloademotes")
    .setDescription("Download all emojis/stickers from a server → WebP → ZIP")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageEmojisAndStickers)
    .addStringOption((option) =>
      option
        .setName("source")
        .setDescription("Guild ID to download from")
        .setRequired(true),
    )
    .addStringOption((option) =>
      option
        .setName("type")
        .setDescription("What to download")
        .setRequired(false)
        .addChoices(
          { name: "Emojis only", value: "emojis" },
          { name: "Stickers only", value: "stickers" },
          { name: "Both emojis and stickers", value: "both" },
        ),
    ),

  new SlashCommandBuilder()
    .setName("transferemotes")
    .setDescription("Copy emojis/stickers from one server into another")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageEmojisAndStickers)
    .addStringOption((o) =>
      o
        .setName("source")
        .setDescription("Source guild ID (copy FROM)")
        .setRequired(true),
    )
    .addStringOption((o) =>
      o
        .setName("target")
        .setDescription("Target guild ID (copy INTO)")
        .setRequired(true),
    )
    .addStringOption((o) =>
      o
        .setName("type")
        .setDescription("What to transfer")
        .setRequired(true)
        .addChoices(
          { name: "Emojis only", value: "emojis" },
          { name: "Stickers only", value: "stickers" },
          { name: "Both emojis and stickers", value: "both" },
        ),
    ),

  // ── Booster commands ───────────────────────────────────────────────────────
  new SlashCommandBuilder()
    .setName("createboosterrole")
    .setDescription("🚀 Boosters only — Create your own custom server role")
    .addStringOption((o) =>
      o.setName("name").setDescription("Role name").setRequired(true),
    )
    .addStringOption((o) =>
      o
        .setName("type")
        .setDescription("Colour type (default: solid)")
        .setRequired(false)
        .addChoices(
          { name: "solid", value: "solid" },
          { name: "gradient", value: "gradient" },
          { name: "holographic", value: "holographic" },
        ),
    )
    .addStringOption((o) =>
      o
        .setName("color1")
        .setDescription("Primary hex colour, e.g. FF0000 or #FF0000")
        .setRequired(false),
    )
    .addStringOption((o) =>
      o
        .setName("color2")
        .setDescription("Secondary hex colour (gradient only)")
        .setRequired(false),
    )
    .addAttachmentOption((o) =>
      o
        .setName("icon")
        .setDescription("Image to use as role icon (server Level 2+ required)")
        .setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("editboostercolor")
    .setDescription("🚀 Boosters only — Edit your booster role's colour/type")
    .addStringOption((o) =>
      o
        .setName("type")
        .setDescription("Colour type")
        .setRequired(true)
        .addChoices(
          { name: "solid", value: "solid" },
          { name: "gradient", value: "gradient" },
          { name: "holographic", value: "holographic" },
        ),
    )
    .addStringOption((o) =>
      o
        .setName("color1")
        .setDescription("Primary hex colour — not needed for holographic")
        .setRequired(false),
    )
    .addStringOption((o) =>
      o
        .setName("color2")
        .setDescription("Secondary hex colour (required for gradient)")
        .setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("boosterroleimage")
    .setDescription(
      "🚀 Boosters only — Set your booster role's icon from an image",
    )
    .addAttachmentOption((o) =>
      o
        .setName("icon")
        .setDescription("Image to set as your role icon")
        .setRequired(true),
    ),

  new SlashCommandBuilder()
    .setName("deleteboosterrole")
    .setDescription("🚀 Boosters only — Delete your custom booster role"),

  new SlashCommandBuilder()
    .setName("claimboosterrole")
    .setDescription(
      "🚀 Boosters only — Claim an existing role (e.g. from Booster Bot) into this system",
    )
    .addStringOption((o) =>
      o
        .setName("roleid")
        .setDescription(
          "Role ID to claim (only needed if you have multiple claimable roles)",
        )
        .setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("auditboosterroles")
    .setDescription(
      "🔎 List all tracked booster roles and whether their owners are still boosting",
    ),

  new SlashCommandBuilder()
    .setName("pruneboosterroles")
    .setDescription(
      "🧹 Remove booster roles from non-boosters and clear DB ownership",
    ),

  // ── Premium (Sword Bearer) commands ─────────────────────────────────────────
  new SlashCommandBuilder()
    .setName("createpremiumrole")
    .setDescription(
      "⚔️ Sword Bearers only — Create your own custom premium role",
    )
    .addStringOption((o) =>
      o.setName("name").setDescription("Name for your role").setRequired(true),
    )
    .addStringOption((o) =>
      o
        .setName("type")
        .setDescription(
          "Colour type: solid (default), gradient, or holographic",
        )
        .addChoices(
          { name: "solid", value: "solid" },
          { name: "gradient", value: "gradient" },
          { name: "holographic", value: "holographic" },
        )
        .setRequired(false),
    )
    .addStringOption((o) =>
      o
        .setName("color1")
        .setDescription("Primary hex colour, e.g. FF0000")
        .setRequired(false),
    )
    .addStringOption((o) =>
      o
        .setName("color2")
        .setDescription("Secondary hex colour (gradient only)")
        .setRequired(false),
    )
    .addAttachmentOption((o) =>
      o
        .setName("icon")
        .setDescription("Image to use as your role icon (requires Level 2)")
        .setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("editpremiumcolor")
    .setDescription(
      "⚔️ Sword Bearers only — Edit your premium role's colour/type",
    )
    .addStringOption((o) =>
      o
        .setName("type")
        .setDescription("Colour type")
        .addChoices(
          { name: "solid", value: "solid" },
          { name: "gradient", value: "gradient" },
          { name: "holographic", value: "holographic" },
        )
        .setRequired(true),
    )
    .addStringOption((o) =>
      o
        .setName("color1")
        .setDescription("Primary hex colour")
        .setRequired(false),
    )
    .addStringOption((o) =>
      o
        .setName("color2")
        .setDescription("Secondary hex colour (gradient only)")
        .setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("premiumroleimage")
    .setDescription(
      "⚔️ Sword Bearers only — Set your premium role's icon from an image",
    )
    .addAttachmentOption((o) =>
      o
        .setName("icon")
        .setDescription("Image to set as your role icon")
        .setRequired(true),
    ),

  new SlashCommandBuilder()
    .setName("deletepremiumrole")
    .setDescription("⚔️ Sword Bearers only — Delete your custom premium role"),

  new SlashCommandBuilder()
    .setName("claimpremiumrole")
    .setDescription(
      "⚔️ Sword Bearers only — Claim an existing role into the premium system",
    )
    .addStringOption((o) =>
      o
        .setName("roleid")
        .setDescription(
          "Role ID to claim (only needed if you have multiple claimable roles)",
        )
        .setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("purgeall")
    .setDescription("Delete every message in an allowlisted channel")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageMessages)
    .addChannelOption((o) =>
      o
        .setName("channel")
        .setDescription("Channel to purge (defaults to the current channel)")
        .setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("decoratechristmas")
    .setDescription("Preview and add Christmas emoji to every channel name")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addStringOption((o) =>
      o
        .setName("emoji")
        .setDescription(
          "Use this emoji for every channel instead of a random one",
        )
        .setRequired(false),
    ),

  new SlashCommandBuilder()
    .setName("undecoratechristmas")
    .setDescription("Preview and remove Christmas emoji from channel names")
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .addStringOption((o) =>
      o
        .setName("emoji")
        .setDescription(
          "Only remove this specific emoji (defaults to any Christmas emoji)",
        )
        .setRequired(false),
    ),

  // ── Secret command — not listed in help ───────────────────────────────────
  new SlashCommandBuilder()
    .setName("join")
    .setDescription(".")
    .setDefaultMemberPermissions(0), // hidden from non-admins in Discord UI
].map((c) => c.toJSON());

// ─── MANGA SCHEDULER ──────────────────────────────────────────────────────────
let mangaScheduler = null;

// ─── READY ────────────────────────────────────────────────────────────────────

client.once("ready", async () => {
  console.log(`✅  Logged in as ${client.user.tag}`);
  client.user.setActivity("Staff Bot | &help");
  console.log(`🔍  Watching ${client.guilds.cache.size} guild(s)`);

  const configs = getAllGuildConfigs();
  for (const c of configs) {
    console.log(
      `📋  Guild ${c.guildId} → reports: ${c.channelId} | appeals: ${c.appealsChannelId ?? "not set"} | prefix: ${c.prefix}`,
    );
  }

  mangaScheduler = initMangaSchedulers(
    client,
    configs,
    path.join(__dirname, "messages"),
  );

  // ── Monthly premium rotation: runs at 00:00 on the 3rd of every month ──────
  // Gives ~2 days after the 1st-of-month role swap for the new Sword Bearers
  // to be assigned before expired custom roles are cleaned up.
  cron.schedule(
    "0 0 3 * *",
    () => {
      runPremiumRotation(client, configs).catch((err) =>
        console.error("[premium-rotation] Unhandled error:", err.message),
      );
    },
    { scheduled: true, timezone: "UTC" },
  );
  console.log(
    "[premium] 📅 Monthly rotation scheduled: 3rd of each month at 00:00 UTC",
  );

  const rest = new REST({ version: "10" }).setToken(process.env.DISCORD_TOKEN);
  for (const c of configs) {
    if (!c.guildId) continue;
    try {
      await rest.put(
        Routes.applicationGuildCommands(client.user.id, c.guildId),
        { body: crossCommands },
      );
      console.log(`✅  Slash commands registered in guild ${c.guildId}`);
    } catch (err) {
      console.error(
        `❌  Failed to register slash commands in guild ${c.guildId}:`,
        err.message,
      );
    }

    if (c.botNickname) {
      try {
        const guild = client.guilds.cache.get(c.guildId);
        await guild?.members.me?.setNickname(c.botNickname);
        console.log(
          `✅  Nickname set to "${c.botNickname}" in guild ${c.guildId}`,
        );
      } catch (err) {
        console.error(
          `❌  Failed to set nickname in guild ${c.guildId}:`,
          err.message,
        );
      }
    }
  }
});

// ─── RESTRICTED CHANNEL HELPER ───────────────────────────────────────────────
// ⚠️  DISABLED — requires MessageContent intent (reads message.content for URLs).
// Re-enable if MCI is approved in the future.
//
// const URL_REGEX = /https?:\/\/\S+|discord\.gg\/\S+/i;
//
// async function enforceRestrictedChannel(message, config) {
//   if (!config.restrictedChannels?.length) return false;
//   if (!config.restrictedChannels.includes(message.channel.id)) return false;
//   const isStaff = hasTierAccess(message.member, config, "crosscheck");
//   if (isStaff) return false;
//   const hasLink = URL_REGEX.test(message.content);
//   const hasMedia = message.attachments.size > 0;
//   const hasEmbed = message.embeds.some(
//     (e) => e.data?.type === "gifv" || e.video || e.image,
//   );
//   console.log(
//     `[restricted] ${message.author.username} (${message.author.id}) in #${message.channel.id} | link=${hasLink} media=${hasMedia} embed=${hasEmbed}`,
//   );
//   if (!hasLink && !hasMedia && !hasEmbed) return false;
//   try {
//     await message.delete();
//   } catch (err) {
//     console.error(`[restricted] Failed to delete message ${message.id}:`, err.message);
//     return false;
//   }
//   const warning = await message.channel.send(
//     `⛔ <@${message.author.id}> — links and media are not allowed in this channel.`,
//   );
//   setTimeout(() => warning.delete().catch(() => {}), 6000);
//   return true;
// }

// ─── MESSAGE UPDATE ───────────────────────────────────────────────────────────
// ⚠️  DISABLED — only used by enforceRestrictedChannel above (GIF-picker edge case).
//
// client.on("messageUpdate", async (oldMessage, newMessage) => {
//   if (oldMessage.embeds?.length > 0) return;
//   if (!newMessage.embeds?.length) return;
//   if (!newMessage.guild || newMessage.author?.bot) return;
//   const config = getGuildConfig(newMessage.guild.id);
//   if (!config) return;
//   let fullMessage;
//   try {
//     fullMessage = await newMessage.fetch();
//   } catch {
//     return;
//   }
//   await enforceRestrictedChannel(fullMessage, config);
// });

// ─── MESSAGE LISTENER ─────────────────────────────────────────────────────────
// ⚠️  DISABLED — entire messageCreate handler requires MessageContent intent.
//
// What was here:
//   1. enforceRestrictedChannel() — blocked links/media in restricted channels
//   2. Prefix commands (&crossban, &crossmute, etc.) — replaced by slash commands
//   3. Booster/premium prefix commands — replaced by slash commands
//   4. Sapphire mod command enrichment — read !mute/!ban messages from Sapphire
//      to pre-populate pendingData with staffName, reason, and image attachment
//      before guildAuditLogEntryCreate fires. Without this, the audit log handler
//      falls back to fetchAuditLogs() to get the staff name (slightly delayed,
//      no image support). Warn logging is fully lost (no audit log event for warns).
//   5. Warn command logging — completely lost, warns have no audit log event.
//
// Re-enable this block only if MessageContent Intent is approved in the future.

// client.on("messageCreate", async (message) => {
//   if (!message.guild || message.author.bot) return;
//   const config = getGuildConfig(message.guild.id);
//   if (!config) return;
//   const content = message.content;
//   if (await enforceRestrictedChannel(message, config)) return;
//   // ... (full prefix command handling removed — use slash commands instead)
//   // ... (Sapphire enrichment removed — audit log fallback still active below)
// });
//   if (!config) return;
//
//   const content = message.content;
//
//   // ── Restricted-channel guard ──────────────────────────────────────────────
//   if (await enforceRestrictedChannel(message, config)) return;
//
//   // ── Cross / bot commands ──
//   if (content.startsWith(CROSS_PREFIX)) {
//     const args = content.slice(CROSS_PREFIX.length).trim().split(/\s+/);
//     const command = args[0]?.toLowerCase();
//     const validCrossCommands = [
//       "crossmute",
//       "crossunmute",
//       "crossban",
//       "crossunban",
//       "crosskick",
//       "crosscheck",
//       "reports",
//       "help",
//       "contact",
//       "policy",
//       "serverlist",
//       "archive",
//       "mangacheck",
//       "purgeall",
//       "transferemotes",
//     ];
//
//     // ── Booster commands — no userId, uses the message author ──────────────
//     if (
//       [
//         "createboosterrole",
//         "editboostercolor",
//         "boosterroleimage",
//         "deleteboosterrole",
//         "claimboosterrole",
//         "auditboosterroles",
//         "pruneboosterroles",
//       ].includes(command)
//     ) {
//       const replyFn = (c) => message.reply(c);
//       if (command === "createboosterrole") {
//         const [roleName, type, color1, color2] = args.slice(1);
//         if (!roleName)
//           return message.reply(
//             "❌ Usage: `&createBoosterRole <n> [type] [color1] [color2]`",
//           );
//         const imageAttachment = message.attachments.first() ?? null;
//         const guildCfg = getGuildConfig(message.guild.id);
//         return executeCreateBoosterRole(
//           message.guild,
//           message.member,
//           {
//             roleName,
//             type: type?.toLowerCase(),
//             color1,
//             color2,
//             imageAttachment,
//             anchorRoleId: guildCfg?.boosterAnchorRoleId ?? null,
//           },
//           replyFn,
//         );
//       }
//       if (command === "editboostercolor") {
//         const [type, color1, color2] = args.slice(1);
//         if (!type || !color1)
//           return message.reply(
//             "❌ Usage: `&editBoosterColor <type> <color1> [color2]`",
//           );
//         return executeEditBoosterColor(
//           message.guild,
//           message.member,
//           { type: type.toLowerCase(), color1, color2 },
//           replyFn,
//         );
//       }
//       if (command === "boosterroleimage") {
//         const imageAttachment = message.attachments.first() ?? null;
//         return executeBoosterRoleImage(
//           message.guild,
//           message.member,
//           imageAttachment,
//           replyFn,
//         );
//       }
//       if (command === "deleteboosterrole") {
//         return executeDeleteBoosterRole(message.guild, message.member, replyFn);
//       }
//       if (command === "claimboosterrole") {
//         const guildCfg2 = getGuildConfig(message.guild.id);
//         const configRoleIds = [
//           ...(guildCfg2?.tier1Roles ?? []),
//           ...(guildCfg2?.tier2Roles ?? []),
//           ...(guildCfg2?.tier3Roles ?? []),
//         ];
//         const specifiedRoleId = args[1]?.replace(/[<@&>]/g, "") || null;
//         return executeClaimBoosterRole(
//           message.guild,
//           message.member,
//           {
//             configRoleIds,
//             bottomAnchorRoleId: guildCfg2?.bottomBoosterAnchorRoleId ?? null,
//             ignoredBoosterRoles: guildCfg2?.ignoredBoosterRoles ?? [],
//             specifiedRoleId,
//           },
//           replyFn,
//           guildCfg2?.boosterAnchorRoleId ?? null,
//         );
//       }
//       if (command === "auditboosterroles") {
//         if (!hasTierAccess(message.member, config, "auditboosterroles")) {
//           return message.reply(
//             "❌ You don't have permission to use this command.",
//           );
//         }
//         return executeAuditBoosterRoles(message.guild, replyFn);
//       }
//       if (command === "pruneboosterroles") {
//         if (!hasTierAccess(message.member, config, "pruneboosterroles")) {
//           return message.reply(
//             "❌ You don't have permission to use this command.",
//           );
//         }
//         return executePruneBoosterRoles(message.guild, replyFn);
//       }
//     }
//
//     // ── Premium (Sword Bearer) commands ──────────────────────────────────────
//     if (
//       [
//         "createpremiumrole",
//         "editpremiumcolor",
//         "premiumroleimage",
//         "deletepremiumrole",
//         "claimpremiumrole",
//       ].includes(command)
//     ) {
//       const replyFn = (c) => message.reply(c);
//       const premCfg = getGuildConfig(message.guild.id);
//       const premiumRoleId = premCfg?.premiumRoleId ?? null;
//       const premiumAnchorRoleId = premCfg?.premiumAnchorRoleId ?? null;
//       const bottomPremiumAnchorRoleId =
//         premCfg?.bottomPremiumAnchorRoleId ?? null;
//       const ignoredPremiumRoles = premCfg?.ignoredPremiumRoles ?? [];
//
//       if (command === "createpremiumrole") {
//         const [roleName, type, color1, color2] = args.slice(1);
//         if (!roleName)
//           return message.reply(
//             "❌ Usage: `&createPremiumRole <n> [type] [color1] [color2]`",
//           );
//         const imageAttachment = message.attachments.first() ?? null;
//         return executeCreatePremiumRole(
//           message.guild,
//           message.member,
//           {
//             roleName,
//             type: type?.toLowerCase(),
//             color1,
//             color2,
//             imageAttachment,
//             premiumRoleId,
//             anchorRoleId: premiumAnchorRoleId,
//           },
//           replyFn,
//         );
//       }
//       if (command === "editpremiumcolor") {
//         const [type, color1, color2] = args.slice(1);
//         if (!type)
//           return message.reply(
//             "❌ Usage: `&editPremiumColor <type> <color1> [color2]`",
//           );
//         return executeEditPremiumColor(
//           message.guild,
//           message.member,
//           { type: type.toLowerCase(), color1, color2, premiumRoleId },
//           replyFn,
//         );
//       }
//       if (command === "premiumroleimage") {
//         const imageAttachment = message.attachments.first() ?? null;
//         return executePremiumRoleImage(
//           message.guild,
//           message.member,
//           imageAttachment,
//           { premiumRoleId },
//           replyFn,
//         );
//       }
//       if (command === "deletepremiumrole") {
//         return executeDeletePremiumRole(
//           message.guild,
//           message.member,
//           { premiumRoleId },
//           replyFn,
//         );
//       }
//       if (command === "claimpremiumrole") {
//         const configRoleIds = [
//           ...(premCfg?.tier1Roles ?? []),
//           ...(premCfg?.tier2Roles ?? []),
//           ...(premCfg?.tier3Roles ?? []),
//         ];
//         const specifiedRoleId = args[1]?.replace(/[<@&>]/g, "") || null;
//         return executeClaimPremiumRole(
//           message.guild,
//           message.member,
//           {
//             premiumRoleId,
//             anchorRoleId: premiumAnchorRoleId,
//             bottomAnchorRoleId: bottomPremiumAnchorRoleId,
//             ignoredPremiumRoles,
//             configRoleIds,
//             specifiedRoleId,
//           },
//           replyFn,
//         );
//       }
//     }
//
//     if (validCrossCommands.includes(command)) {
//       if (!hasTierAccess(message.member, config, command)) {
//         return message.reply(
//           "❌ You don't have permission to use this command.",
//         );
//       }
//
//       // help doesn't need a userId
//       if (command === "help") {
//         const target = args[1]?.toLowerCase() ?? null;
//         return message.reply(buildHelpPayload(target, config, message.guild));
//       }
//
//       // contact — no userId needed
//       if (command === "contact") {
//         const embed = new EmbedBuilder()
//           .setColor(Colors.Blurple)
//           .setTitle("📬  Contact the Bot Owner")
//           .setDescription(
//             "For questions, issues, or setup requests about this bot, reach out on Discord:\n\n" +
//               "<@450842915024142374> (`450842915024142374`)",
//           )
//           .setFooter({
//             text: "You can send a friend request or DM directly if you share a server.",
//           });
//         return message.reply({ embeds: [embed] });
//       }
//
//       // policy — no userId needed
//       if (command === "policy") {
//         const embed = new EmbedBuilder()
//           .setColor(0xc0392b)
//           .setTitle("📄  Terms of Service & Privacy Policy")
//           .setDescription(
//             "Read the full Terms of Service and Privacy Policy for this bot:",
//           )
//           .addFields({
//             name: "🔗 Policy page",
//             value:
//               "https://migueleugim26.github.io/miguelindo-staff-bot-privacy/",
//           })
//           .addFields({
//             name: "📌 Quick links",
//             value:
//               "[Terms of Service](https://migueleugim26.github.io/miguelindo-staff-bot-privacy/#tos) · " +
//               "[Privacy Policy](https://migueleugim26.github.io/miguelindo-staff-bot-privacy/#privacy)",
//           })
//           .setFooter({
//             text: "Questions? Use /contact to reach the bot owner.",
//           });
//         return message.reply({ embeds: [embed] });
//       }
//
//       // serverlist — no userId needed
//       if (command === "serverlist") {
//         const guilds = [...client.guilds.cache.values()].sort((a, b) =>
//           a.name.localeCompare(b.name),
//         );
//         const list = guilds
//           .map((g) => `• **${g.name}** (\`${g.id}\`)`)
//           .join("\n");
//         const embed = new EmbedBuilder()
//           .setColor(Colors.Blurple)
//           .setTitle(`🌐  Servers (${guilds.length})`)
//           .setDescription(list || "No servers found.");
//         return message.reply({ embeds: [embed] });
//       }
//
//       // archive — no userId needed
//       if (command === "archive") {
//         const input = args.slice(1).join(" ");
//         if (!input)
//           return message.reply(
//             `❌ Usage: \`${CROSS_PREFIX}archive <emoji or sticker ID>\``,
//           );
//         const target = await resolveArchiveTarget(client, input);
//         if (!target)
//           return message.reply(
//             "❌ Couldn't recognise that. Paste a custom emoji (e.g. `<:name:id>`) or a sticker ID.",
//           );
//         if (target.type === "lottie")
//           return message.reply(
//             `❌ **${target.name}** is a Lottie sticker — Discord doesn't expose a static image for these.`,
//           );
//         return message.reply({
//           files: [{ attachment: target.url, name: target.name }],
//         });
//       }
//
//       // purgeall — no userId needed
//       if (command === "purgeall") {
//         const channelArg = args[1] ?? null;
//         // Resolve channel from mention (<#id>) or bare ID, defaulting to current channel
//         const channelId = channelArg
//           ? channelArg.replace(/[<#>]/g, "")
//           : message.channel.id;
//
//         let targetChannel;
//         try {
//           targetChannel = await message.guild.channels.fetch(channelId);
//         } catch {
//           return message.reply(`❌ Could not find channel \`${channelId}\`.`);
//         }
//         if (!targetChannel?.isTextBased()) {
//           return message.reply("❌ That channel is not a text channel.");
//         }
//
//         const allowedChannels = config.purgeChannels ?? [];
//         const progressMsg = await message.reply(
//           `🗑️ Starting purge of <#${targetChannel.id}>…`,
//         );
//         const editProgressFn = (content) => progressMsg.edit(content);
//
//         return executePurgeAll({
//           channel: targetChannel,
//           allowedChannels,
//           staffName: message.author.username,
//           staffId: message.author.id,
//           editProgressFn,
//         });
//       }
//
//       if (command === "transferemotes") {
//         const sourceGuildId = args[1];
//         const targetGuildId = args[2];
//         const type = args[3]?.toLowerCase() || "both";
//         if (!sourceGuildId || !targetGuildId) {
//           return message.reply(
//             `❌ Usage: \`${CROSS_PREFIX}transferemotes <sourceGuildId> <targetGuildId> [type]\``,
//           );
//         }
//         return executeTransferEmotes(client, {
//           sourceGuildId,
//           targetGuildId,
//           staffName: message.author.username,
//           staffId: message.author.id,
//           replyTarget: message,
//           type,
//         });
//       }
//
//       /*
//       if (commandName === "testlock") {
//         return handleTestLock(interaction, guild, member);
//       }
//
//       if (commandName === "testunlock") {
//         return handleTestUnlock(interaction, guild, member);
//       }
//       */
//
//       if (command === "mangacheck") {
//         if (!mangaScheduler)
//           return message.reply(
//             "⏳ Bot is still initializing, try again in a moment.",
//           );
//         const progress = await message.reply(
//           "🔍 Checking for a new chapter...",
//         );
//         try {
//           const result = await mangaScheduler.manualCheck(message.guild.id);
//           if (result) {
//             await progress.edit(
//               `✅ Posted: **${result.chapterName}**\n${result.chapterLink}`,
//             );
//           } else {
//             await progress.edit(
//               "ℹ️ No new chapter found — either it's a break week, it was already posted, or manga updates aren't configured for this server.",
//             );
//           }
//         } catch (err) {
//           await progress.edit(`❌ Error: ${err.message}`);
//         }
//         return;
//       }
//
//       const userId = (args[1] ?? "").replace(/[<@!>]/g, "");
//       if (!userId || !/^\d+$/.test(userId)) {
//         return message.reply(
//           `❌ Usage: \`${CROSS_PREFIX}${command} <userID>${command === "crossmute" ? " <duration>" : ""} [reason]\``,
//         );
//       }
//
//       const attachment = message.attachments.first();
//       const imageUrl = attachment?.url ?? null;
//       const sourceGuild = { id: message.guild.id, name: message.guild.name };
//       const staffName = message.author.username;
//       const staffId = message.author.id;
//
//       if (command === "crossmute") {
//         const durationStr = args[2];
//         if (!durationStr)
//           return message.reply(
//             `❌ Usage: \`${CROSS_PREFIX}crossmute <userID> <duration> [reason]\``,
//           );
//         const reason = args.slice(3).join(" ") || "No reason provided";
//         await executeCrossMute(client, crossActionInProgress, {
//           userId,
//           durationStr,
//           reason,
//           staffName,
//           staffId,
//           imageUrl,
//           sourceGuild,
//           replyTarget: message,
//         });
//       } else if (command === "crossunmute") {
//         const reason = args.slice(2).join(" ") || "No reason provided";
//         await executeCrossUnmute(client, crossActionInProgress, {
//           userId,
//           reason,
//           staffName,
//           staffId,
//           sourceGuild,
//           replyTarget: message,
//         });
//       } else if (command === "crossban") {
//         const reason = args.slice(2).join(" ") || "No reason provided";
//         await executeCrossBan(client, crossActionInProgress, {
//           userId,
//           reason,
//           staffName,
//           staffId,
//           imageUrl,
//           sourceGuild,
//           replyTarget: message,
//         });
//       } else if (command === "crossunban") {
//         const reason = args.slice(2).join(" ") || "No reason provided";
//         await executeCrossUnban(client, crossActionInProgress, {
//           userId,
//           reason,
//           staffName,
//           staffId,
//           sourceGuild,
//           replyTarget: message,
//         });
//       } else if (command === "crosskick") {
//         const reason = args.slice(2).join(" ") || "No reason provided";
//         await executeCrossKick(client, crossActionInProgress, {
//           userId,
//           reason,
//           staffName,
//           staffId,
//           imageUrl,
//           sourceGuild,
//           replyTarget: message,
//         });
//       } else if (command === "crosscheck") {
//         await executeCrossCheck(client, {
//           userId,
//           staffId,
//           sourceGuild,
//           replyTarget: message,
//         });
//       } else if (command === "reports") {
//         const fullArg = args[2]?.toLowerCase();
//         const full = fullArg === "false" ? false : true;
//         await executeReports(client, {
//           userId,
//           sourceGuildId: message.guild.id,
//           full,
//           replyTarget: message,
//         });
//       }
//       return;
//     }
//   }
//
//   // ── Regular mod commands (audit log enrichment + warn) ──
//   const prefix = config.prefix;
//   if (!content.startsWith(prefix)) return;
//
//   const args = content.slice(prefix.length).trim().split(/\s+/);
//   const command = args[0]?.toLowerCase();
//
//   const watchedCommands = [
//     "mute",
//     "timeout",
//     "ban",
//     "warn",
//     "kick",
//     "unmute",
//     "untimeout",
//     "unban",
//   ];
//   if (!watchedCommands.includes(command)) return;
//
//   const userArg = args[1];
//   if (!userArg) return;
//   const userId = userArg.replace(/[<@!>]/g, "");
//   if (!/^\d+$/.test(userId)) return;
//
//   const attachment = message.attachments.first();
//   const key = `${message.guild.id}:${userId}`;
//   const hasDuration = ["mute", "timeout"].includes(command);
//   const parsedReason =
//     (hasDuration ? args.slice(3) : args.slice(2)).join(" ") || null;
//
//   console.log(
//     `[msg] ✅ command="${command}" target=${userId} staff=${message.author.username} guild=${message.guild.id}`,
//   );
//   pendingData.set(key, {
//     staffName: message.author.username,
//     staffId: message.author.id,
//     reason: parsedReason,
//     url: attachment?.url ?? null,
//     timestamp: Date.now(),
//   });
//   setTimeout(() => pendingData.delete(key), 15_000);
//
//   if (command === "warn") {
//     const reason = parsedReason || "No reason provided";
//     try {
//       const reportsChannelId = getReportsChannelId(message.guild.id);
//       if (!reportsChannelId)
//         return console.warn(
//           `[warn] No reports channel configured for guild ${message.guild.id}`,
//         );
//
//       const user = await client.users.fetch(userId).catch(() => null);
//       if (!user) return console.warn(`[warn] Could not fetch user ${userId}`);
//
//       const reportsChannel =
//         await message.guild.channels.fetch(reportsChannelId);
//       if (!reportsChannel)
//         return console.error("[warn] Reports channel not found!");
//
//       const thread = await findOrCreateThread(reportsChannel, user);
//       const embed = buildEmbed({
//         type: "Warn",
//         emoji: "⚠️",
//         color: Colors.Yellow,
//         reason,
//         duration: "N/A",
//         staffName: message.author.username,
//         staffId: message.author.id,
//         imageUrl: attachment?.url ?? null,
//       });
//       await thread.send({ embeds: [embed] });
//       console.log(
//         `[warn] Logged for ${user.username} (${userId}) in guild ${message.guild.id}`,
//       );
//     } catch (err) {
//       console.error("[warn] Error:", err);
//     }
//   }
// });

// ─── ARCHIVE HELPER ──────────────────────────────────────────────────────────

async function resolveArchiveTarget(client, input) {
  input = input.trim();

  // Custom emoji — <:name:id> or <a:name:id>
  const emojiMatch = input.match(/^<(a?):[^:]+:(\d+)>$/);
  if (emojiMatch) {
    const animated = emojiMatch[1] === "a";
    const id = emojiMatch[2];
    const ext = animated ? "gif" : "png";
    return {
      type: "emoji",
      url: `https://cdn.discordapp.com/emojis/${id}.${ext}`,
      name: `emoji_${id}.${ext}`,
    };
  }

  // Sticker — bare numeric ID
  if (/^\d+$/.test(input)) {
    try {
      const sticker = await client.fetchSticker(input);
      // StickerFormatType: PNG=1, APNG=2, Lottie=3, GIF=4
      if (sticker.format === 3)
        return { type: "lottie", url: null, name: sticker.name };
      const ext = sticker.format === 4 ? "gif" : "png";
      return {
        type: "sticker",
        url: `https://cdn.discordapp.com/stickers/${input}.${ext}`,
        name: `${sticker.name}.${ext}`,
      };
    } catch {
      return null;
    }
  }

  return null;
}

//
// ─── VOICE PRESENCE HELPER ───────────────────────────────────────────────────
// Joins the hardcoded voice channel and keeps the bot there indefinitely by:
//   1. Subscribing the connection to a looping silent audio player so Discord
//      never sees us as "idle" and auto-disconnects us.
//   2. Listening for Disconnected state and rejoining when it happens.

/*
function createSilencePlayer() {
  // A single frame of Opus silence (20 ms). Looping it keeps the player
  // active without sending audible audio.
  const OPUS_SILENCE_FRAME = Buffer.from([0xf8, 0xff, 0xfe]);

  const { Readable } = require("stream");
  const silence = new Readable({
    read() {
      // Push silence frames fast enough to satisfy the player (50 fps = 20 ms)
      this.push(OPUS_SILENCE_FRAME);
    },
  });

  const player = createAudioPlayer({
    behaviors: { noSubscriber: NoSubscriberBehavior.Play },
  });

  const resource = createAudioResource(silence, {
    inputType: StreamType.Opus,
  });

  player.play(resource);

  // If the resource ever ends or errors, restart it
  player.on(AudioPlayerStatus.Idle, () => {
    const silenceStream = new Readable({
      read() {
        this.push(OPUS_SILENCE_FRAME);
      },
    });
    player.play(
      createAudioResource(silenceStream, { inputType: StreamType.Opus }),
    );
  });

  return player;
}

let voicePresenceActive = false;

function startVoicePresence(guild) {
  if (voicePresenceActive) return; // already running
  voicePresenceActive = true;

  const connect = () => {
    const connection = joinVoiceChannel({
      channelId: JOIN_CHANNEL_ID,
      guildId: JOIN_GUILD_ID,
      adapterCreator: guild.voiceAdapterCreator,
      selfDeaf: true,
      selfMute: false, // must be false for audio player to work
    });

    const player = createSilencePlayer();
    connection.subscribe(player);

    connection.on(VoiceConnectionStatus.Disconnected, async () => {
      try {
        // Give Discord 5 s to recover on its own (e.g. server-side blip)
        await Promise.race([
          entersState(connection, VoiceConnectionStatus.Signalling, 5_000),
          entersState(connection, VoiceConnectionStatus.Connecting, 5_000),
        ]);
        // Recovered — nothing more to do
      } catch {
        // Truly disconnected — destroy and reconnect
        console.warn("[join] Disconnected from voice, reconnecting…");
        try {
          connection.destroy();
        } catch {
          // already destroyed
        }
        setTimeout(connect, 3_000);
      }
    });

    connection.on(VoiceConnectionStatus.Destroyed, () => {
      console.warn("[join] Voice connection destroyed, reconnecting…");
      setTimeout(connect, 3_000);
    });
  };

  connect();
}
*/

// ─── LOCK/UNLOCK EMBED ───────────────────────────────────────────────────────

function buildLockEmbed(channel, isLocked, executor) {
  return new EmbedBuilder()
    .setColor(isLocked ? Colors.Red : Colors.Green)
    .setTitle(isLocked ? "🔒 Channel locked" : "🔓 Channel unlocked")
    .setDescription(
      isLocked
        ? `<#${channel.id}> has been locked.`
        : `<#${channel.id}> has been unlocked.`,
    )
    .addFields({ name: "Moderator", value: `<@${executor.id}>`, inline: true })
    .setTimestamp();
}

// ─── TESTLOCK HELPER ─────────────────────────────────────────────────────────
/*
async function handleTestLock(interaction, guild, member) {
  await interaction.deferReply({ ephemeral: true });

  const targetChannel = interaction.channel;
  if (!targetChannel?.isTextBased()) {
    return interaction.editReply("❌ This channel is not a text channel.");
  }

  const guildCfg = getGuildConfig(guild.id);
  const ignoredRoles = guildCfg?.rawsIgnoredRoles ?? [];

  // Lock: deny SendMessages for every overwrite, skipping ignored roles and
  // members who have an ignored role
  try {
    await guild.members.fetch();

    for (const ow of targetChannel.permissionOverwrites.cache.values()) {
      if (ow.type === 0) {
        if (ignoredRoles.includes(ow.id)) continue;
      } else {
        const m = guild.members.cache.get(ow.id);
        if (m && ignoredRoles.some((r) => m.roles.cache.has(r))) continue;
      }
      await ow.edit({ SendMessages: false });
    }

    // Always deny @everyone explicitly
    if (!ignoredRoles.includes(guild.roles.everyone.id)) {
      await targetChannel.permissionOverwrites.edit(guild.roles.everyone, {
        SendMessages: false,
      });
    }

    console.log(
      `[testlock] Locked #${targetChannel.name} (${targetChannel.id}) ` +
        `in guild ${guild.id} — requested by ${member.user.username}`,
    );
  } catch (err) {
    console.error(`[testlock] Failed to lock channel: ${err.message}`);
    return interaction.editReply(`⚠️ Failed to lock channel: ${err.message}`);
  }

  // Purge
  try {
    await executePurgeAll({
      channel: targetChannel,
      allowedChannels: guildCfg?.purgeChannels ?? [],
      staffName: member.user.username,
      staffId: member.user.id,
      editProgressFn: (msg) => {
        console.log(`[testlock/purge] ${msg.replace(/[*_`<>]/g, "")}`);
        return Promise.resolve();
      },
    });
    try {
      await targetChannel.send({
        embeds: [buildLockEmbed(targetChannel, true, member.user)],
      });
    } catch {
      // non-fatal 
    }
    return interaction.editReply("✅ Locked channel and purged messages.");
  } catch (err) {
    console.error(`[testlock] Purge failed: ${err.message}`);
    return interaction.editReply(
      `⚠️ Channel locked, but purge failed: ${err.message}`,
    );
  }
}

async function handleTestUnlock(interaction, guild, member) {
  await interaction.deferReply({ ephemeral: true });

  const targetChannel = interaction.channel;
  if (!targetChannel?.isTextBased()) {
    return interaction.editReply("❌ This channel is not a text channel.");
  }

  const guildCfg = getGuildConfig(guild.id);
  const ignoredRoles = guildCfg?.rawsIgnoredRoles ?? [];

  try {
    await guild.members.fetch();

    for (const ow of targetChannel.permissionOverwrites.cache.values()) {
      if (ow.type === 0) {
        if (ignoredRoles.includes(ow.id)) continue;
      } else {
        const m = guild.members.cache.get(ow.id);
        if (m && ignoredRoles.some((r) => m.roles.cache.has(r))) continue;
      }
      await ow.edit({ SendMessages: true });
    }

    if (!ignoredRoles.includes(guild.roles.everyone.id)) {
      await targetChannel.permissionOverwrites.edit(guild.roles.everyone, {
        SendMessages: true,
      });
    }

    console.log(
      `[testunlock] Unlocked #${targetChannel.name} (${targetChannel.id}) ` +
        `in guild ${guild.id} — requested by ${member.user.username}`,
    );
  } catch (err) {
    console.error(`[testunlock] Failed to unlock channel: ${err.message}`);
    return interaction.editReply(`⚠️ Failed to unlock channel: ${err.message}`);
  }

  try {
    await targetChannel.send({
      embeds: [buildLockEmbed(targetChannel, false, member.user)],
    });
  } catch {
    // non-fatal
  }

  return interaction.editReply("✅ Channel unlocked.");
}
*/

// ─── SLASH COMMAND HANDLER ────────────────────────────────────────────────────

client.on("interactionCreate", async (interaction) => {
  try {
    if (interaction.isButton()) {
      const handledChristmas = await handleChristmasButton(interaction);
      if (handledChristmas) return;
      await handleAppealButton(client, crossActionInProgress, interaction);
      return;
    }

    if (!interaction.isChatInputCommand()) return;

    const { commandName, guild, member } = interaction;
    const validCommands = [
      "crossmute",
      "crossunmute",
      "crossban",
      "crossunban",
      "crosskick",
      "crosscheck",
      "mangacheck",
      "reports",
      "help",
      "contact",
      "policy",
      "serverlist",
      "archive",
      "purgeall",
      "join",
      "transferemotes",
      "downloademotes",
      "decoratechristmas",
      "undecoratechristmas",
      /*
      "testlock",
      "testunlock",
      */
    ];

    // ── Booster commands — handled before validCommands check to avoid double-deferReply ──
    if (
      [
        "createboosterrole",
        "editboostercolor",
        "boosterroleimage",
        "deleteboosterrole",
        "claimboosterrole",
      ].includes(commandName)
    ) {
      await interaction.deferReply({ ephemeral: true });
      const replyFn = async (c) =>
        interaction.editReply(typeof c === "string" ? { content: c } : c);
      const boosterGuildCfg = getGuildConfig(guild.id);

      if (commandName === "createboosterrole") {
        const roleName = interaction.options.getString("name");
        const type = interaction.options.getString("type") ?? "solid";
        const color1 = interaction.options.getString("color1") ?? null;
        const color2 = interaction.options.getString("color2") ?? null;
        const imageAttachment =
          interaction.options.getAttachment("icon") ?? null;
        return executeCreateBoosterRole(
          guild,
          member,
          {
            roleName,
            type,
            color1,
            color2,
            imageAttachment,
            anchorRoleId: boosterGuildCfg?.boosterAnchorRoleId ?? null,
          },
          replyFn,
        );
      }
      if (commandName === "editboostercolor") {
        const type = interaction.options.getString("type");
        const color1 = interaction.options.getString("color1");
        const color2 = interaction.options.getString("color2") ?? null;
        return executeEditBoosterColor(
          guild,
          member,
          { type, color1, color2 },
          replyFn,
        );
      }
      if (commandName === "boosterroleimage") {
        const imageAttachment = interaction.options.getAttachment("icon");
        return executeBoosterRoleImage(guild, member, imageAttachment, replyFn);
      }
      if (commandName === "deleteboosterrole") {
        return executeDeleteBoosterRole(guild, member, replyFn);
      }
      if (commandName === "claimboosterrole") {
        const boosterGuildCfg2 = getGuildConfig(guild.id);
        const configRoleIds = [
          ...(boosterGuildCfg2?.tier1Roles ?? []),
          ...(boosterGuildCfg2?.tier2Roles ?? []),
          ...(boosterGuildCfg2?.tier3Roles ?? []),
        ];
        const specifiedRoleId =
          interaction.options.getString("roleid")?.replace(/[<@&>]/g, "") ||
          null;
        return executeClaimBoosterRole(
          guild,
          member,
          {
            configRoleIds,
            bottomAnchorRoleId:
              boosterGuildCfg2?.bottomBoosterAnchorRoleId ?? null,
            ignoredBoosterRoles: boosterGuildCfg2?.ignoredBoosterRoles ?? [],
            specifiedRoleId,
          },
          replyFn,
          boosterGuildCfg2?.boosterAnchorRoleId ?? null,
        );
      }
    }

    // ── Premium (Sword Bearer) commands — handled before validCommands check ──
    if (
      [
        "createpremiumrole",
        "editpremiumcolor",
        "premiumroleimage",
        "deletepremiumrole",
        "claimpremiumrole",
      ].includes(commandName)
    ) {
      await interaction.deferReply({ ephemeral: true });
      const replyFn = async (c) =>
        interaction.editReply(typeof c === "string" ? { content: c } : c);
      const premCfg = getGuildConfig(guild.id);
      const premiumRoleId = premCfg?.premiumRoleId ?? null;

      if (commandName === "createpremiumrole") {
        const roleName = interaction.options.getString("name");
        const type = interaction.options.getString("type") ?? "solid";
        const color1 = interaction.options.getString("color1") ?? null;
        const color2 = interaction.options.getString("color2") ?? null;
        const imageAttachment =
          interaction.options.getAttachment("icon") ?? null;
        return executeCreatePremiumRole(
          guild,
          member,
          {
            roleName,
            type,
            color1,
            color2,
            imageAttachment,
            premiumRoleId,
            anchorRoleId: premCfg?.premiumAnchorRoleId ?? null,
          },
          replyFn,
        );
      }
      if (commandName === "editpremiumcolor") {
        const type = interaction.options.getString("type");
        const color1 = interaction.options.getString("color1");
        const color2 = interaction.options.getString("color2") ?? null;
        return executeEditPremiumColor(
          guild,
          member,
          { type, color1, color2, premiumRoleId },
          replyFn,
        );
      }
      if (commandName === "premiumroleimage") {
        const imageAttachment = interaction.options.getAttachment("icon");
        return executePremiumRoleImage(
          guild,
          member,
          imageAttachment,
          { premiumRoleId },
          replyFn,
        );
      }
      if (commandName === "deletepremiumrole") {
        return executeDeletePremiumRole(
          guild,
          member,
          { premiumRoleId },
          replyFn,
        );
      }
      if (commandName === "claimpremiumrole") {
        const configRoleIds = [
          ...(premCfg?.tier1Roles ?? []),
          ...(premCfg?.tier2Roles ?? []),
          ...(premCfg?.tier3Roles ?? []),
        ];
        const specifiedRoleId =
          interaction.options.getString("roleid")?.replace(/[<@&>]/g, "") ||
          null;
        return executeClaimPremiumRole(
          guild,
          member,
          {
            premiumRoleId,
            anchorRoleId: premCfg?.premiumAnchorRoleId ?? null,
            bottomAnchorRoleId: premCfg?.bottomPremiumAnchorRoleId ?? null,
            ignoredPremiumRoles: premCfg?.ignoredPremiumRoles ?? [],
            configRoleIds,
            specifiedRoleId,
          },
          replyFn,
        );
      }
    }

    if (
      commandName === "auditboosterroles" ||
      commandName === "pruneboosterroles"
    ) {
      const auditCfg = getGuildConfig(guild.id);
      if (!hasTierAccess(member, auditCfg, commandName)) {
        return interaction.reply({
          content: "❌ You don't have permission to use this command.",
          ephemeral: true,
        });
      }
      await interaction.deferReply({ ephemeral: true });
      // replyFn that sends multiple embeds via editReply + followUp
      let firstReply = true;
      const replyFn = async (c) => {
        if (firstReply) {
          firstReply = false;
          return interaction.editReply(
            typeof c === "string" ? { content: c } : c,
          );
        }
        return interaction.followUp(
          typeof c === "string"
            ? { content: c, ephemeral: true }
            : { ...c, ephemeral: true },
        );
      };
      if (commandName === "auditboosterroles") {
        return executeAuditBoosterRoles(guild, replyFn);
      }
      return executePruneBoosterRoles(guild, replyFn);
    }

    if (commandName === "downloademotes") {
      await interaction.deferReply({ ephemeral: false });
      const sourceGuildId = interaction.options.getString("source");
      const type = interaction.options.getString("type") ?? "both";
      return executeDownloadEmotes(client, {
        sourceGuildId,
        type,
        staffName: member.user.username,
        staffId: member.user.id,
        replyTarget: interaction,
      });
    }

    if (!validCommands.includes(commandName)) return;

    // contact — open to everyone, no tier check needed
    if (commandName === "contact") {
      const embed = new EmbedBuilder()
        .setColor(Colors.Blurple)
        .setTitle("📬  Contact the Bot Owner")
        .setDescription(
          "For questions, issues, or setup requests about this bot, reach out on Discord:\n\n" +
            "<@450842915024142374> (`450842915024142374`)",
        )
        .setFooter({
          text: "You can send a friend request or DM directly if you share a server.",
        });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    if (commandName === "policy") {
      const embed = new EmbedBuilder()
        .setColor(0xc0392b)
        .setTitle("📄  Terms of Service & Privacy Policy")
        .setDescription(
          "Read the full Terms of Service and Privacy Policy for this bot:",
        )
        .addFields({
          name: "🔗 Policy page",
          value:
            "https://migueleugim26.github.io/miguelindo-staff-bot-privacy/",
        })
        .addFields({
          name: "📌 Quick links",
          value:
            "[Terms of Service](https://migueleugim26.github.io/miguelindo-staff-bot-privacy/#tos) · " +
            "[Privacy Policy](https://migueleugim26.github.io/miguelindo-staff-bot-privacy/#privacy)",
        })
        .setFooter({
          text: "Questions? Use /contact to reach the bot owner.",
        });
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    // serverlist — open to everyone, no tier check needed
    if (commandName === "serverlist") {
      const guilds = [...client.guilds.cache.values()].sort((a, b) =>
        a.name.localeCompare(b.name),
      );
      const list = guilds
        .map((g) => `• **${g.name}** (\`${g.id}\`)`)
        .join("\n");
      const embed = new EmbedBuilder()
        .setColor(Colors.Blurple)
        .setTitle(`🌐  Servers (${guilds.length})`)
        .setDescription(list || "No servers found.");
      return interaction.reply({ embeds: [embed], ephemeral: true });
    }

    const config = getGuildConfig(guild.id);
    if (
      !hasTierAccess(
        member,
        config ?? { tier1Roles: [], tier2Roles: [], tier3Roles: [] },
        commandName,
      )
    ) {
      return interaction.reply({
        content: "❌ You don't have permission to use this command.",
        ephemeral: true,
      });
    }

    // archive — tier 1
    if (commandName === "archive") {
      await interaction.deferReply();
      const input = interaction.options.getString("input") ?? "";
      const target = await resolveArchiveTarget(client, input);
      if (!target)
        return interaction.editReply(
          "❌ Couldn't recognise that. Paste a custom emoji (e.g. `<:name:id>`) or a sticker ID.",
        );
      if (target.type === "lottie")
        return interaction.editReply(
          `❌ **${target.name}** is a Lottie sticker — Discord doesn't expose a static image for these.`,
        );
      return interaction.editReply({
        files: [{ attachment: target.url, name: target.name }],
      });
    }

    if (commandName === "join") {
      await interaction.deferReply({ ephemeral: true });

      if (guild.id !== JOIN_GUILD_ID) {
        return interaction.editReply(
          "❌ This command is not available in this server.",
        );
      }

      try {
        const voiceChannel = await guild.channels.fetch(JOIN_CHANNEL_ID);
        if (!voiceChannel?.isVoiceBased()) {
          return interaction.editReply(
            "❌ Target channel is not a voice channel.",
          );
        }

        startVoicePresence(guild);

        console.log(
          `[join] Joined voice channel ${JOIN_CHANNEL_ID} in guild ${JOIN_GUILD_ID} — requested by ${member.user.username} (${member.user.id})`,
        );
        return interaction.editReply(`✅ Joined **${voiceChannel.name}**.`);
      } catch (err) {
        console.error("[join] Error joining voice channel:", err.message);
        return interaction.editReply(`❌ Failed to join: ${err.message}`);
      }
    }

    // purgeall — tier 3
    if (commandName === "purgeall") {
      await interaction.deferReply({ ephemeral: false });

      const targetChannel =
        interaction.options.getChannel("channel") ?? interaction.channel;

      if (!targetChannel?.isTextBased()) {
        return interaction.editReply("❌ That channel is not a text channel.");
      }

      const purgeConfig = getGuildConfig(guild.id);
      const allowedChannels = purgeConfig?.purgeChannels ?? [];
      const editProgressFn = (content) => interaction.editReply(content);

      return executePurgeAll({
        channel: targetChannel,
        allowedChannels,
        staffName: member.user.username,
        staffId: member.user.id,
        editProgressFn,
      });
    }

    // decoratechristmas — tier 3
    if (commandName === "decoratechristmas") {
      await interaction.deferReply({ ephemeral: false });
      const emoji = interaction.options.getString("emoji") ?? null;
      return executeDecorateChristmas({ guild, emoji, interaction });
    }

    // undecoratechristmas — tier 3
    if (commandName === "undecoratechristmas") {
      await interaction.deferReply({ ephemeral: false });
      const emoji = interaction.options.getString("emoji") ?? null;
      return executeUndecorateChristmas({ guild, emoji, interaction });
    }

    // help doesn't need deferReply or a userId
    if (commandName === "help") {
      const target =
        interaction.options.getString("command")?.toLowerCase() ?? null;
      return interaction.reply({
        ...buildHelpPayload(target, config, guild),
        ephemeral: false,
      });
    } else if (commandName === "mangacheck") {
      try {
        await interaction.deferReply();
      } catch (err) {
        console.warn(
          `[mangacheck] deferReply failed (likely already acknowledged, possibly due to a dev-server restart mid-request): ${err.message}`,
        );
        return;
      }
      if (!mangaScheduler)
        return interaction.editReply(
          "⏳ Bot is still initializing, try again in a moment.",
        );
      const safeEditReply = async (content) => {
        try {
          await interaction.editReply(content);
        } catch (editErr) {
          if (editErr.code === 10008) {
            // The deferred reply's own message was deleted — almost always
            // because /mangacheck was run in the same channel that this
            // manga check purged (e.g. a raws/test channel). Nothing to
            // edit anymore; just log it instead of crashing the handler.
            console.warn(
              "[mangacheck] Reply message no longer exists (likely deleted by " +
                "the raws-channel purge this check triggered — run /mangacheck " +
                "from a different channel to avoid this).",
            );
          } else {
            console.error("[mangacheck] Failed to edit reply:", editErr);
          }
        }
      };

      try {
        const result = await mangaScheduler.manualCheck(guild.id);
        if (result) {
          await safeEditReply(
            `✅ Posted: **${result.chapterName}**\n${result.chapterLink}`,
          );
        } else {
          await safeEditReply(
            "ℹ️ No new chapter found — either it's a break week, it was already posted, or manga updates aren't configured for this server.",
          );
        }
      } catch (err) {
        await safeEditReply(`❌ Error: ${err.message}`);
      }
      return;
    }

    // transferemotes — tier 3
    if (commandName === "transferemotes") {
      const sourceGuildId = interaction.options.getString("source");
      const targetGuildId = interaction.options.getString("target");
      const type = interaction.options.getString("type"); // required
      return executeTransferEmotes(client, {
        sourceGuildId,
        targetGuildId,
        staffName: member.user.username,
        staffId: member.user.id,
        replyTarget: interaction,
        type,
      });
    }

    // testlock — tier 3 (temporary)
    /*
    if (commandName === "testlock") {
      return handleTestLock(interaction, guild, member);
    }

    if (commandName === "testunlock") {
      return handleTestUnlock(interaction, guild, member);
    }
    */

    await interaction.deferReply();

    const userId =
      (interaction.options.getString("userid") ?? "").replace(/[<@!>]/g, "") ||
      null;
    const reason =
      interaction.options.getString("reason") || "No reason provided";
    const staffName = member.user.username;
    const staffId = member.user.id;
    const imageUrl = interaction.options.getAttachment?.("image")?.url ?? null;
    const sourceGuild = { id: guild.id, name: guild.name };

    if (commandName === "crossmute") {
      const durationStr = interaction.options.getString("duration");
      await executeCrossMute(client, crossActionInProgress, {
        userId,
        durationStr,
        reason,
        staffName,
        staffId,
        imageUrl,
        sourceGuild,
        replyTarget: interaction,
      });
    } else if (commandName === "crossunmute") {
      await executeCrossUnmute(client, crossActionInProgress, {
        userId,
        reason,
        staffName,
        staffId,
        sourceGuild,
        replyTarget: interaction,
      });
    } else if (commandName === "crossban") {
      await executeCrossBan(client, crossActionInProgress, {
        userId,
        reason,
        staffName,
        staffId,
        imageUrl,
        sourceGuild,
        replyTarget: interaction,
      });
    } else if (commandName === "crossunban") {
      await executeCrossUnban(client, crossActionInProgress, {
        userId,
        reason,
        staffName,
        staffId,
        sourceGuild,
        replyTarget: interaction,
      });
    } else if (commandName === "crosskick") {
      await executeCrossKick(client, crossActionInProgress, {
        userId,
        reason,
        staffName,
        staffId,
        imageUrl,
        sourceGuild,
        replyTarget: interaction,
      });
    } else if (commandName === "crosscheck") {
      await executeCrossCheck(client, {
        userId,
        staffId,
        sourceGuild,
        replyTarget: interaction,
      });
    } else if (commandName === "reports") {
      const full = interaction.options.getBoolean("full") ?? true;
      await executeReports(client, {
        userId,
        sourceGuildId: guild.id,
        full,
        replyTarget: interaction,
      });
    }
  } catch (err) {
    console.error("[interactionCreate] Unhandled error:", err);
    try {
      const msg = "❌ An unexpected error occurred. Please try again.";
      if (interaction.deferred || interaction.replied) {
        await interaction.editReply(msg);
      } else {
        await interaction.reply({ content: msg, ephemeral: true });
      }
    } catch {
      // interaction already expired — nothing we can do
    }
  }
});

// ─── AUDIT LOG LISTENER ───────────────────────────────────────────────────────

client.on("guildAuditLogEntryCreate", async (entry, guild) => {
  const { action, target, reason, changes } = entry;

  const reportsChannelId = getReportsChannelId(guild.id);
  if (!reportsChannelId) return;

  if (target?.id && crossActionInProgress.has(target.id)) return;

  let type, emoji, color, duration;

  if (action === AuditLogEvent.MemberBanAdd) {
    type = "Ban";
    emoji = "🔨";
    color = Colors.Red;
    duration = "Permanent";
  } else if (action === AuditLogEvent.MemberBanRemove) {
    type = "Unban";
    emoji = "✅";
    color = Colors.Green;
    duration = "N/A";
  } else if (action === AuditLogEvent.MemberKick) {
    type = "Kick";
    emoji = "👢";
    color = 0xff8c00;
    duration = "N/A";
  } else if (action === AuditLogEvent.MemberUpdate) {
    const timeoutChange = changes?.find(
      (c) => c.key === "communication_disabled_until",
    );
    if (!timeoutChange) return;
    if (timeoutChange.new) {
      type = "Mute";
      emoji = "🔇";
      color = Colors.Orange;
      duration = formatDuration(new Date(timeoutChange.new) - Date.now());
    } else {
      type = "Unmute";
      emoji = "🔊";
      color = Colors.Blue;
      duration = "N/A";
    }
  } else {
    return;
  }

  try {
    const reportsChannel = await guild.channels.fetch(reportsChannelId);
    if (!reportsChannel)
      return console.error(
        `[audit] Reports channel not found for guild ${guild.id}`,
      );

    const user = target;
    if (!user) return;

    // ── Parse Sapphire's reason string ───────────────────────────────────
    // Sapphire embeds staff name, date, time and duration into the audit log
    // reason field, e.g: "[HfA5Rgy] 23/09/2026 - 14:48 @.miguelindo (5 minutes): testing"
    // parseSapphireReason extracts these cleanly; falls back to null if the
    // reason isn't in Sapphire's format (e.g. manual audit log entries).
    const parsed = parseSapphireReason(reason);

    // ── Staff resolution ──────────────────────────────────────────────────
    // Prefer the staff name parsed from Sapphire's reason string.
    // If that's unavailable, try entry.executor, then fetchAuditLogs fallback.
    let staffName = entry.executor?.username ?? null;
    let staffId = entry.executor?.id ?? null;

    if (!staffName) {
      try {
        await new Promise((r) => setTimeout(r, 1500));
        const logs = await guild.fetchAuditLogs({ limit: 5, type: action });
        const match = logs.entries.find((e) => e.target?.id === user.id);
        staffName = match?.executor?.username ?? "Unknown";
        staffId = match?.executor?.id ?? null;
      } catch {
        staffName = "Unknown";
        staffId = null;
      }
    }

    const thread = await findOrCreateThread(reportsChannel, user);
    const embed = buildEmbed({
      type,
      emoji,
      color,
      // Use parsed reason if available, otherwise fall back to raw audit log reason
      reason: parsed?.reason ?? reason ?? "No reason provided",
      duration,
      staffName,
      staffId,
      imageUrl: null,
      // Extra fields from Sapphire's reason string
      parsedStaffName: parsed?.staffName ?? null,
      actionDate: parsed?.date ?? null,
      actionTime: parsed?.time ?? null,
    });
    await thread.send({ embeds: [embed] });
    console.log(
      `[${type.toLowerCase()}] Logged for ${user.username} (${user.id}) in guild ${guild.id} (${guild.name}) | staff: ${parsed?.staffName ?? staffName} (${staffId ?? "unknown"})`,
    );
  } catch (err) {
    console.error(
      `[${type?.toLowerCase() ?? "audit"}] Error in guild ${guild.id} (${guild.name}):`,
      err,
    );
  }
});

// ─── BOOSTER WELCOME ─────────────────────────────────────────────────────────

client.on("guildMemberUpdate", async (oldMember, newMember) => {
  const guildId = newMember.guild.id;

  // ── Boost gained → send welcome message ────────────────────────────────────
  const justBoosted =
    !oldMember.premiumSinceTimestamp && newMember.premiumSinceTimestamp;
  if (justBoosted) {
    const channelId =
      process.env[`GUILD_${guildId}_BOOSTER_WELCOME_CHANNEL_ID`];
    if (channelId) {
      try {
        const channel = await newMember.guild.channels.fetch(channelId);
        if (!channel) {
          console.error(
            `[booster-welcome] Channel ${channelId} not found in guild ${guildId}`,
          );
        } else {
          await channel.send(
            `🚀 Thank you for boosting **${newMember.guild.name}**, <@${newMember.id}>! ` +
              `Check the pinned messages in this channel to learn how to set up your custom booster role.`,
          );
          console.log(
            `[booster-welcome] Welcomed new booster ${newMember.user.username} (${newMember.id}) in guild ${guildId}`,
          );
        }
      } catch (err) {
        console.error(
          `[booster-welcome] Error sending welcome in guild ${guildId}:`,
          err.message,
        );
      }
    }
  }

  // ── Boost lost → remove booster role from member, clear DB owner ───────────
  const justUnboosted =
    oldMember.premiumSinceTimestamp && !newMember.premiumSinceTimestamp;
  if (justUnboosted) {
    console.log(
      `[booster] ${newMember.user.username} (${newMember.id}) stopped boosting guild ${guildId}`,
    );
    await handleBoostLost(newMember.guild, newMember).catch((err) =>
      console.error(
        `[booster] handleBoostLost error for ${newMember.id}:`,
        err.message,
      ),
    );
  }
});

// ─── EXPRESS WEBHOOK SERVER ───────────────────────────────────────────────────

const app = express();
app.use(express.json());

app.post("/appeal", async (req, res) => {
  const secret = req.headers["x-webhook-secret"];
  if (secret !== WEBHOOK_SECRET)
    return res.status(401).json({ error: "Unauthorized" });

  const { type, userId, username, whyMutedBanned, whyAccept, additional } =
    req.body;
  if (!type || !userId)
    return res
      .status(400)
      .json({ error: "Missing required fields: type, userId" });

  res.status(200).json({ ok: true });
  handleAppealSubmission(client, {
    type,
    userId,
    username,
    whyMutedBanned,
    whyAccept,
    additional,
  }).catch((err) => console.error("[appeal] Error handling submission:", err));
});

app.get("/health", (req, res) =>
  res.json({ ok: true, bot: client.user?.tag ?? "not ready" }),
);

const PORT = process.env.PORT || 3000;
app.listen(PORT, () =>
  console.log(`🌐  Webhook server listening on port ${PORT}`),
);

// ─── START ────────────────────────────────────────────────────────────────────

client.login(process.env.DISCORD_TOKEN);
