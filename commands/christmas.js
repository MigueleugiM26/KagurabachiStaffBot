"use strict";

const {
  EmbedBuilder,
  Colors,
  ButtonBuilder,
  ButtonStyle,
  ActionRowBuilder,
  ChannelType,
} = require("discord.js");

// ─── CHRISTMAS EMOJI POOL ───────────────────────────────────────────────────

const CHRISTMAS_EMOJIS = [
  "🎄",
  "🎅",
  "🤶",
  "🦌",
  "⛄",
  "❄️",
  "🔔",
  "🎁",
  "🧑‍🎄",
  "🍪",
  "🥛",
  "⭐",
  "✨",
  "🕯️",
  "🍬",
];

function randomChristmasEmoji() {
  return CHRISTMAS_EMOJIS[Math.floor(Math.random() * CHRISTMAS_EMOJIS.length)];
}

// Channel types we decorate. Categories are intentionally excluded.
const RENAMEABLE_TYPES = new Set([
  ChannelType.GuildText,
  ChannelType.GuildVoice,
  ChannelType.GuildAnnouncement,
  ChannelType.GuildForum,
  ChannelType.GuildStageVoice,
  ChannelType.GuildMedia,
]);

// ─── NAME HELPERS ────────────────────────────────────────────────────────────

/**
 * Discord channel names can't contain most emoji+space combos cleanly in all
 * surfaces, but Discord *does* allow emoji and spaces in text/voice/category
 * names (they just get slugified for "text" channels — spaces become dashes,
 * emoji are stripped). Voice/category/forum/stage channel names preserve
 * spaces and emoji as typed. We still build the "decorated" name the same
 * way for all types; Discord will apply its own display rules, and the
 * preview will reflect what we're about to request.
 */
function decoratedName(originalName, emoji) {
  return `${emoji} ${originalName} ${emoji}`;
}

/**
 * Returns { emoji, stripped } if the name starts and ends with the SAME
 * emoji (one of `pool`, or any emoji if pool is null) separated by a space,
 * otherwise null.
 */
function detectDecoration(name, pool) {
  // Split on the literal space Discord keeps between emoji and text for
  // voice/category/forum/stage channels. For text channels, Discord may
  // have converted the leading/trailing " " into "-", so check both.
  const candidates = pool ?? CHRISTMAS_EMOJIS;

  for (const emoji of candidates) {
    const spaced = `${emoji} `;
    const spacedEnd = ` ${emoji}`;
    const dashed = `${emoji}-`;
    const dashedEnd = `-${emoji}`;

    const startsSpaced = name.startsWith(spaced);
    const startsDashed = name.startsWith(dashed);
    const endsSpaced = name.endsWith(spacedEnd);
    const endsDashed = name.endsWith(dashedEnd);

    if ((startsSpaced || startsDashed) && (endsSpaced || endsDashed)) {
      const start = startsSpaced ? spaced.length : dashed.length;
      const end = endsSpaced ? spacedEnd.length : dashedEnd.length;
      const stripped = name.slice(start, name.length - end);
      if (stripped.length > 0) {
        return { emoji, stripped };
      }
    }
  }
  return null;
}

// ─── PREVIEW BUILDING ────────────────────────────────────────────────────────

/**
 * Builds the list of { channel, oldName, newName } plan entries for decorate.
 * @param {import("discord.js").Guild} guild
 * @param {string|null} forcedEmoji — if set, use this emoji for every channel
 */
function buildDecoratePlan(guild, forcedEmoji) {
  const channels = [...guild.channels.cache.values()].filter((c) =>
    RENAMEABLE_TYPES.has(c.type),
  );

  // Pool to check against when deciding if a channel is "already decorated":
  // if the user gave a specific emoji, only that one counts; otherwise any
  // emoji from the Christmas pool counts.
  const checkPool = forcedEmoji ? [forcedEmoji] : CHRISTMAS_EMOJIS;

  const plan = [];
  for (const channel of channels) {
    if (detectDecoration(channel.name, checkPool)) continue; // already decorated — skip

    const emoji = forcedEmoji ?? randomChristmasEmoji();
    const newName = decoratedName(channel.name, emoji);
    plan.push({ channel, oldName: channel.name, newName, emoji });
  }
  return plan;
}

/**
 * Builds the list of { channel, oldName, newName } plan entries for
 * undecorate. Only includes channels that currently match the decoration
 * pattern (either the forced emoji, or any emoji from the Christmas pool).
 */
function buildUndecoratePlan(guild, forcedEmoji) {
  const channels = [...guild.channels.cache.values()].filter((c) =>
    RENAMEABLE_TYPES.has(c.type),
  );

  const pool = forcedEmoji ? [forcedEmoji] : CHRISTMAS_EMOJIS;

  const plan = [];
  for (const channel of channels) {
    const match = detectDecoration(channel.name, pool);
    if (match) {
      plan.push({
        channel,
        oldName: channel.name,
        newName: match.stripped,
        emoji: match.emoji,
      });
    }
  }
  return plan;
}

// ─── PREVIEW EMBED ───────────────────────────────────────────────────────────

const MAX_FIELD_CHARS = 1000; // keep well under Discord's 1024 embed field limit

function chunkLines(lines, maxChars) {
  const chunks = [];
  let current = "";
  for (const line of lines) {
    if (current.length + line.length + 1 > maxChars) {
      chunks.push(current);
      current = "";
    }
    current += (current ? "\n" : "") + line;
  }
  if (current) chunks.push(current);
  return chunks;
}

function buildPreviewEmbed({ title, color, plan, emptyMessage }) {
  const embed = new EmbedBuilder().setColor(color).setTitle(title);

  if (plan.length === 0) {
    embed.setDescription(emptyMessage);
    return [embed];
  }

  const lines = plan.map(
    (p) => `${p.channel.toString()} \`${p.oldName}\` → \`${p.newName}\``,
  );
  const chunks = chunkLines(lines, MAX_FIELD_CHARS);

  chunks.forEach((chunk, i) => {
    embed.addFields({
      name: i === 0 ? `Channels (${plan.length})` : "\u200b",
      value: chunk,
    });
  });

  return [embed];
}

// ─── CONFIRM / CANCEL BUTTONS ───────────────────────────────────────────────

function buildConfirmRow(customIdPrefix, disabled = false) {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`${customIdPrefix}_confirm`)
      .setLabel("Apply")
      .setStyle(ButtonStyle.Success)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`${customIdPrefix}_cancel`)
      .setLabel("Cancel")
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
  );
}

// In-memory store of pending plans, keyed by the interaction/message id that
// owns the confirm/cancel buttons. Entries are short-lived (a few minutes).
const pendingPlans = new Map();
const PENDING_TTL_MS = 5 * 60 * 1000;

function storePlan(key, plan, meta) {
  pendingPlans.set(key, { plan, meta, createdAt: Date.now() });
  setTimeout(() => pendingPlans.delete(key), PENDING_TTL_MS).unref?.();
}

function takePlan(key) {
  const entry = pendingPlans.get(key);
  pendingPlans.delete(key);
  return entry;
}

// ─── EXECUTE RENAME PLAN ────────────────────────────────────────────────────

// Discord hard-limits channel-name changes to roughly 2 per 10 minutes PER
// CHANNEL (separate from the usual per-route rate limit). If we hit that,
// discord.js's request manager will just sit there waiting out the retry-
// after, which can be many minutes and, with no logging, looks like a hang.
// We cap how long we'll wait on any single rename so one slow/stuck channel
// can't block the whole batch forever.
const RENAME_TIMEOUT_MS = 20_000;

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Timed out after ${ms}ms waiting on ${label}`)),
      ms,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Applies a rename plan sequentially (Discord rate-limits channel renames
 * per-guild, roughly 2 per 10 minutes per channel but looser guild-wide —
 * we space calls out to be safe) and reports results.
 *
 * @param {Array<{channel, oldName, newName}>} plan
 * @param {string} reason
 * @param {(status: {done:number, total:number, failed:number}) => void} [onProgress]
 */
async function applyRenamePlan(plan, reason, onProgress) {
  let done = 0;
  let failed = 0;
  const errors = [];

  console.log(
    `[christmas] Starting rename batch: ${plan.length} channel(s). Reason: "${reason}"`,
  );

  for (const [index, entry] of plan.entries()) {
    const label = `#${entry.channel.name} (${entry.channel.id})`;
    console.log(
      `[christmas] (${index + 1}/${plan.length}) Renaming ${label} → "${entry.newName}"`,
    );

    const start = Date.now();
    try {
      await withTimeout(
        entry.channel.setName(entry.newName, reason),
        RENAME_TIMEOUT_MS,
        label,
      );
      done += 1;
      console.log(
        `[christmas] (${index + 1}/${plan.length}) ✅ Renamed ${label} in ${Date.now() - start}ms`,
      );
    } catch (err) {
      failed += 1;
      const errMsg = `${entry.channel.toString()}: ${err.message}`;
      errors.push(errMsg);
      console.error(
        `[christmas] (${index + 1}/${plan.length}) ❌ Failed to rename ${label} after ${Date.now() - start}ms: ${err.message}`,
      );
      if (err.code)
        console.error(`[christmas]   Discord error code: ${err.code}`);
    }
    onProgress?.({ done: done + failed, total: plan.length, failed });
    // Small delay to stay well within Discord's channel-update rate limits.
    await new Promise((r) => setTimeout(r, 1500));
  }

  console.log(
    `[christmas] Batch finished: ${done} renamed, ${failed} failed, out of ${plan.length} total.`,
  );

  return { done, failed, errors };
}

// ─── ENTRY POINTS ────────────────────────────────────────────────────────────

/**
 * /decoratechristmas
 * @param {object} opts
 * @param {import("discord.js").Guild} opts.guild
 * @param {string|null} opts.emoji — user-supplied emoji, or null for random
 * @param {import("discord.js").ChatInputCommandInteraction} opts.interaction
 */
async function executeDecorateChristmas({ guild, emoji, interaction }) {
  console.log(
    `[christmas] /decoratechristmas requested by ${interaction.member.user.tag} in guild ${guild.id}` +
      (emoji ? ` with forced emoji "${emoji}"` : " (random emoji)"),
  );
  const plan = buildDecoratePlan(guild, emoji ?? null);
  console.log(
    `[christmas] Decorate plan built: ${plan.length} channel(s) to rename.`,
  );

  const [embed] = buildPreviewEmbed({
    title: "🎄 Decorate Christmas — Preview",
    color: Colors.Green,
    plan,
    emptyMessage:
      "No channels to decorate — everything's either not renameable or already decorated.",
  });

  if (plan.length === 0) {
    return interaction.editReply({ embeds: [embed] });
  }

  const row = buildConfirmRow("xmas_decorate");
  const message = await interaction.editReply({
    embeds: [embed],
    components: [row],
  });

  storePlan(message.id, plan, {
    type: "decorate",
    staffId: interaction.member.user.id,
  });

  return message;
}

/**
 * /undecoratechristmas
 */
async function executeUndecorateChristmas({ guild, emoji, interaction }) {
  console.log(
    `[christmas] /undecoratechristmas requested by ${interaction.member.user.tag} in guild ${guild.id}` +
      (emoji ? ` with forced emoji "${emoji}"` : " (any Christmas emoji)"),
  );
  const plan = buildUndecoratePlan(guild, emoji ?? null);
  console.log(
    `[christmas] Undecorate plan built: ${plan.length} channel(s) to rename.`,
  );

  const [embed] = buildPreviewEmbed({
    title: "🧹 Undecorate Christmas — Preview",
    color: Colors.Red,
    plan,
    emptyMessage: emoji
      ? `No channels found with \`${emoji}\` at the start and end of their name.`
      : "No channels found with a Christmas emoji at the start and end of their name.",
  });

  if (plan.length === 0) {
    return interaction.editReply({ embeds: [embed] });
  }

  const row = buildConfirmRow("xmas_undecorate");
  const message = await interaction.editReply({
    embeds: [embed],
    components: [row],
  });

  storePlan(message.id, plan, {
    type: "undecorate",
    staffId: interaction.member.user.id,
  });

  return message;
}

/**
 * Handles button presses for both commands' confirm/cancel buttons.
 * Call this from the interactionCreate button dispatcher.
 */
async function handleChristmasButton(interaction) {
  const { customId } = interaction;
  if (
    !customId.startsWith("xmas_decorate_") &&
    !customId.startsWith("xmas_undecorate_")
  ) {
    return false; // not ours
  }

  const isDecorate = customId.startsWith("xmas_decorate_");
  const action = customId.endsWith("_confirm") ? "confirm" : "cancel";
  const messageId = interaction.message.id;

  console.log(
    `[christmas] Button pressed: ${customId} by ${interaction.user.tag} (${interaction.user.id})`,
  );

  const entry = takePlan(messageId);

  // Only the staff member who ran the command may confirm/cancel.
  if (entry && interaction.user.id !== entry.meta.staffId) {
    // put the plan back since this press doesn't count
    pendingPlans.set(messageId, entry);
    await interaction.reply({
      content:
        "❌ Only the person who ran this command can confirm or cancel it.",
      ephemeral: true,
    });
    return true;
  }

  if (!entry) {
    console.warn(
      `[christmas] No pending plan found for message ${messageId} — expired or already used.`,
    );
    await interaction.update({
      components: [
        buildConfirmRow(isDecorate ? "xmas_decorate" : "xmas_undecorate", true),
      ],
    });
    await interaction.followUp({
      content: "⌛ This preview has expired. Please run the command again.",
      ephemeral: true,
    });
    return true;
  }

  if (action === "cancel") {
    console.log(
      `[christmas] Plan for message ${messageId} cancelled by ${interaction.user.tag}.`,
    );
    await interaction.update({
      components: [
        buildConfirmRow(isDecorate ? "xmas_decorate" : "xmas_undecorate", true),
      ],
    });
    await interaction.followUp({
      content: "❌ Cancelled — no channels were renamed.",
      ephemeral: true,
    });
    return true;
  }

  // confirm
  console.log(
    `[christmas] Plan for message ${messageId} confirmed by ${interaction.user.tag} — ${entry.plan.length} channel(s) queued.`,
  );
  await interaction.update({
    components: [
      buildConfirmRow(isDecorate ? "xmas_decorate" : "xmas_undecorate", true),
    ],
  });

  const reason = `${isDecorate ? "Decorate" : "Undecorate"} Christmas — requested by ${interaction.user.tag}`;

  const progressEmbed = new EmbedBuilder()
    .setColor(isDecorate ? Colors.Green : Colors.Red)
    .setTitle(
      isDecorate ? "🎄 Decorating channels…" : "🧹 Undecorating channels…",
    )
    .setDescription(`0 / ${entry.plan.length} renamed`);

  const progressMsg = await interaction.followUp({ embeds: [progressEmbed] });

  try {
    let lastEdit = 0;
    const { done, failed, errors } = await applyRenamePlan(
      entry.plan,
      reason,
      async (status) => {
        const now = Date.now();
        // throttle edits so we don't hit our own rate limits
        if (now - lastEdit < 3000 && status.done < status.total) return;
        lastEdit = now;
        progressEmbed.setDescription(
          `${status.done} / ${status.total} processed` +
            (status.failed ? ` (${status.failed} failed)` : ""),
        );
        await progressMsg.edit({ embeds: [progressEmbed] }).catch((editErr) => {
          console.error(
            `[christmas] Failed to edit progress message: ${editErr.message}`,
          );
        });
      },
    );

    const resultEmbed = new EmbedBuilder()
      .setColor(failed > 0 ? Colors.Orange : Colors.Green)
      .setTitle(
        isDecorate
          ? "🎄 Decorate Christmas — Done"
          : "🧹 Undecorate Christmas — Done",
      )
      .setDescription(
        `✅ Renamed **${done}** channel(s).` +
          (failed > 0 ? `\n⚠️ Failed to rename **${failed}** channel(s).` : ""),
      );

    if (errors.length > 0) {
      const errChunks = chunkLines(errors, MAX_FIELD_CHARS);
      errChunks.forEach((chunk, i) => {
        resultEmbed.addFields({
          name: i === 0 ? "Errors" : "\u200b",
          value: chunk,
        });
      });
    }

    await progressMsg.edit({ embeds: [resultEmbed] }).catch(() => {});
  } catch (err) {
    // applyRenamePlan itself isn't expected to throw (it catches per-channel
    // errors), but guard against anything unexpected so the progress message
    // never gets stuck silently.
    console.error(
      `[christmas] Unexpected error while applying rename plan: ${err.stack || err.message}`,
    );
    await progressMsg
      .edit({
        embeds: [
          new EmbedBuilder()
            .setColor(Colors.Red)
            .setTitle("❌ Something went wrong")
            .setDescription(
              `Unexpected error: \`${err.message}\`. Check the bot logs for details.`,
            ),
        ],
      })
      .catch(() => {});
  }

  return true;
}

module.exports = {
  CHRISTMAS_EMOJIS,
  executeDecorateChristmas,
  executeUndecorateChristmas,
  handleChristmasButton,
};
