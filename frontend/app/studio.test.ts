import { it, expect } from "vitest";
import { suggest } from "./studio";
it.each([
  ["最近通勤老是坐过站，挺有意思", "idea"],
  ["直接写一份逐字稿", "research"],
  ["这个题目不要联网，先存一下", "save"],
  ["一张纸飞机到月球的距离。", "idea"],
  ["把纸飞机带到太空扔出去，它能一路滑翔到月球吗？", "research"],
  ["只改第一段开头", "rewrite"],
  ["我对记忆感兴趣", "idea"],
  ["为什么海水是咸的？", "research"],
  ["这期讲晕车，2 分钟", "research"],
  ["第一段\n第二段\n按这份资料生成逐字稿", "research"],
  ["先存一下，暂时不用做", "save"],
  ["只保存，别生成", "save"],
  ["闭眼就一定不晕车，是真的吗？", "research"],
  ["只做策划", "research"],
  ["只给三个选题", "idea"],
  ["生成口播稿", "research"],
  ["先存一下为什么天是蓝的", "save"],
])("判断 %s", (text, expected) => expect(suggest(text)).toBe(expected));
