type GreetingPeriod = "morning" | "midday" | "evening" | "lateNight";
type GreetingLanguage = "zh-CN" | "ja" | "en";

const GREETINGS: Record<GreetingPeriod, string[]> = {
  morning: [
    "早上好，{name}！今天想先做点什么？",
    "早安，{name}。新的一天，从哪里开始？",
    "早上好，{name}，要一起梳理今天的计划吗？",
    "早安！今天有什么新想法，{name}？",
    "早上好，{name}。准备好开始了吗？",
    "{name}，早安。先从最重要的一件事开始？",
    "新的一天开始了，{name}。有什么我可以帮你？",
    "早上好，{name}！今天的目标是什么？",
    "早安，{name}。把手头的难题交给我吧。",
    "{name}，早上好。今天想探索什么？",
    "早安！要不要先做个快速计划，{name}？",
    "早上好，{name}。我们一起把想法落地吧。",
    "早安，{name}。准备先推进哪个项目？"
  ],
  midday: [
    "中午好，{name}。现在想处理什么？",
    "{name}，午安。有什么任务需要一起推进？",
    "午间好，{name}。要继续手头的工作，还是开启新想法？",
    "下午好，{name}。今天的进展还顺利吗？",
    "{name}，现在想让我帮你解决什么？",
    "午安，{name}。我们接着把事情做好吧。",
    "{name}，下午想从哪个问题开始？",
    "中午好！把你的想法告诉我吧，{name}。",
    "下午好，{name}。需要一起整理一下思路吗？",
    "午安，{name}。今天有什么值得先完成的事？",
    "{name}，来一起推进下一步吧。",
    "中午好，{name}。我可以帮你查找、规划或动手实现。"
  ],
  evening: [
    "晚上好，{name}。今晚想一起完成什么？",
    "{name}，晚安之前还有什么想推进的？",
    "晚上好！今天有什么新进展，{name}？",
    "{name}，我们来收个尾，或者开启一个新想法？",
    "夜色正好，{name}。有什么问题想一起琢磨？",
    "晚上好，{name}。需要我帮你整理今天的思路吗？",
    "{name}，今晚想先解决哪件事？",
    "晚间好，{name}。把你的计划交给我一起看看吧。",
    "晚上好！还有什么任务值得我们一起完成？",
    "{name}，今天辛苦了。接下来我能帮上什么？",
    "晚上好，{name}。想继续项目还是聊个新点子？",
    "{name}，我们把最后一个问题也处理好吧。",
    "夜晚开始了，{name}。准备好一起动手了吗？"
  ],
  lateNight: [
    "夜深了，{name}。还有什么想法要记下来？",
    "{name}，深夜好。有什么我可以安静地帮你处理？",
    "还没休息吗，{name}？要不要先把这个问题理清？",
    "深夜好，{name}。我们慢慢来，先从一件事开始。",
    "{name}，这个点还在忙呀。需要我搭把手吗？",
    "夜深人静，{name}。正适合专注解决一个难题。",
    "{name}，有什么值得在睡前记下的灵感？",
    "深夜好。把还没想通的地方告诉我吧，{name}。",
    "{name}，我在。现在最想完成什么？",
    "夜已经深了，{name}。要一起做个简短的收尾吗？",
    "深夜也有好点子，{name}。说来听听。",
    "{name}，先把思路放在这里，明天也能接着做。"
  ]
};

const LOCALIZED_GREETINGS: Record<Exclude<GreetingLanguage, "zh-CN">, Record<GreetingPeriod, string[]>> = {
  en: {
    morning: ["Good morning, {name}. What should we work on first?", "Morning, {name}. Ready to make a plan?", "A fresh start, {name}. What is on your mind?", "Good morning, {name}. How can I help today?", "Morning, {name}. Which project comes first?"],
    midday: ["Hello, {name}. What would you like to tackle?", "Good afternoon, {name}. How is your day going?", "Ready for the next step, {name}?", "What can I help you move forward, {name}?", "Hi, {name}. Shall we sort out your next task?"],
    evening: ["Good evening, {name}. What shall we finish tonight?", "Hi, {name}. Want to wrap something up or start fresh?", "Good evening, {name}. What is the next idea?", "You made it through the day, {name}. How can I help?", "Evening, {name}. Shall we keep a project moving?"],
    lateNight: ["Still up, {name}? What should we untangle?", "Late night, {name}. We can take it one step at a time.", "Anything you would like to note down, {name}?", "I am here, {name}. What is on your mind?", "Let us make a quick plan for tomorrow, {name}."]
  },
  ja: {
    morning: ["おはようございます、{name}。今日は何から始めましょう？", "おはようございます、{name}。今日の計画を一緒に立てますか？", "新しい一日ですね、{name}。何を進めましょう？", "おはようございます、{name}。お手伝いできることはありますか？", "{name}、まずはどのプロジェクトに取り組みますか？"],
    midday: ["こんにちは、{name}。何から取り組みましょう？", "午後も進めていきましょう、{name}。", "{name}、次のステップを一緒に考えますか？", "今日は順調ですか、{name}？", "こんにちは、{name}。次のタスクを整理しましょうか？"],
    evening: ["こんばんは、{name}。今夜は何を進めましょう？", "{name}、今日の作業をまとめますか、それとも新しいことを始めますか？", "こんばんは、{name}。次のアイデアを聞かせてください。", "今日もお疲れさまでした、{name}。何をお手伝いしましょう？", "こんばんは、{name}。プロジェクトをもう少し進めますか？"],
    lateNight: ["まだ起きていますか、{name}？一緒に整理しましょう。", "夜も遅いですね、{name}。一つずつ進めましょう。", "{name}、覚えておきたいことはありますか？", "ここにいますよ、{name}。何を考えていますか？", "明日のために短い計画を立てましょうか、{name}？"]
  }
};

export function getGreeting(name: string, languageOrNow: GreetingLanguage | Date = "zh-CN", maybeNow = new Date()): string {
  const language = languageOrNow instanceof Date ? "zh-CN" : languageOrNow;
  const now = languageOrNow instanceof Date ? languageOrNow : maybeNow;
  const choices = greetingChoices(language, now);
  const greeting = choices[Math.floor(Math.random() * choices.length)];
  const fallbackName = language === "en" ? "you" : language === "ja" ? "あなた" : "你";
  return greeting.replaceAll("{name}", name.trim() || fallbackName);
}

/** A short welcome line for layouts that show the user's name separately. */
export function getGreetingMessage(language: GreetingLanguage, now = new Date()): string {
  const choices = greetingChoices(language, now);
  return choices[Math.floor(Math.random() * choices.length)]
    .replaceAll("{name}", "")
    .replace(/,\s*\./g, ".")
    .replace(/，\s*([。！？])/g, "$1")
    .replace(/、\s*([。！？])/g, "$1")
    .replace(/^[，,、]\s*/, "")
    .replace(/[，,、]\s*$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function greetingChoices(language: GreetingLanguage, now: Date): string[] {
  const hour = now.getHours();
  const period: GreetingPeriod = hour >= 5 && hour < 11
    ? "morning"
    : hour >= 11 && hour < 17
      ? "midday"
      : hour >= 17 && hour < 22
        ? "evening"
        : "lateNight";
  return language === "zh-CN" ? GREETINGS[period] : LOCALIZED_GREETINGS[language][period];
}
