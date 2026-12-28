"use client";

import React, { useRef, useState } from "react";
import { X, CheckCircle2, XCircle, Trophy, RotateCcw, ChevronRight } from "lucide-react";
import clsx from "clsx";
import Markdown from "./Markdown";
import type { Quiz, QuizQuestion } from "@/types";

interface QuizModalProps {
  quiz: Quiz;
  /** Saves the first run. Resolves to false if that failed. */
  onFinish: (answers: number[]) => Promise<boolean>;
  onClose: () => void;
}

type AnswerState = "unanswered" | "correct" | "wrong";
type SaveState = "saving" | "saved" | "failed";

export default function QuizModal({ quiz, onFinish, onClose }: QuizModalProps) {
  const questions: QuizQuestion[] = quiz.questions;
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [answerState, setAnswerState] = useState<AnswerState>("unanswered");
  const [score, setScore] = useState(0);
  const [finished, setFinished] = useState(false);
  const [saveState, setSaveState] = useState<SaveState | null>(null);
  const [isPractice, setIsPractice] = useState(false);
  // Only the first run counts: after that the student has seen the answers
  const answers = useRef<number[]>([]);

  const current = questions[currentIdx];

  const handleSelect = (idx: number) => {
    if (answerState !== "unanswered") return;
    setSelectedOption(idx);

    const isCorrect = idx === current.correctIndex;
    setAnswerState(isCorrect ? "correct" : "wrong");
    if (isCorrect) setScore((s) => s + 1);
    if (!isPractice) answers.current[currentIdx] = idx;
  };

  const save = async () => {
    setSaveState("saving");
    setSaveState((await onFinish(answers.current)) ? "saved" : "failed");
  };

  const handleNext = () => {
    if (currentIdx < questions.length - 1) {
      setCurrentIdx((i) => i + 1);
      setSelectedOption(null);
      setAnswerState("unanswered");
    } else {
      setFinished(true);
      if (!isPractice) void save();
    }
  };

  const handleRestart = () => {
    setIsPractice(true);
    setCurrentIdx(0);
    setSelectedOption(null);
    setAnswerState("unanswered");
    setScore(0);
    setFinished(false);
  };

  const percentage = Math.round((score / questions.length) * 100);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm animate-fade-in">
      <div className="bg-bg-secondary border border-border rounded-2xl shadow-2xl w-full max-w-lg mx-4 max-h-[calc(100dvh-2rem)] flex flex-col overflow-hidden animate-slide-up">
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-border">
          <div>
            <h2 className="text-text-primary font-semibold text-sm">{quiz.title}</h2>
            {!finished && (
              <p className="text-text-muted text-xs mt-0.5">
                Question {currentIdx + 1} of {questions.length}
                {isPractice && " · Practice"}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            title="Close quiz"
            className="p-1.5 rounded-lg hover:bg-bg-tertiary text-text-secondary transition-colors"
          >
            <X size={16} />
          </button>
        </div>

        {finished ? (
          /* Results screen */
          <div className="px-5 py-8 text-center overflow-y-auto">
            <div className="text-6xl mb-4">
              {percentage >= 80 ? "🎉" : percentage >= 60 ? "👍" : "📚"}
            </div>
            <h3 className="text-text-primary font-bold text-xl mb-1">
              {percentage >= 80
                ? "Excellent!"
                : percentage >= 60
                ? "Good job!"
                : "Keep learning!"}
            </h3>
            <p className="text-text-secondary text-sm mb-6">
              You scored{" "}
              <span
                className={clsx(
                  "font-bold",
                  percentage >= 80
                    ? "text-accent-green"
                    : percentage >= 60
                    ? "text-accent-orange"
                    : "text-accent-red"
                )}
              >
                {score}/{questions.length} ({percentage}%)
              </span>
            </p>

            {/* Score bar */}
            <div className="w-full bg-bg-tertiary rounded-full h-2 mb-6">
              <div
                className={clsx(
                  "h-2 rounded-full transition-all duration-1000",
                  percentage >= 80
                    ? "bg-accent-green"
                    : percentage >= 60
                    ? "bg-accent-orange"
                    : "bg-accent-red"
                )}
                style={{ width: `${percentage}%` }}
              />
            </div>

            <p className="text-xs text-text-secondary mb-6" role="status">
              {isPractice ? (
                "Practice run. Your first try is the one that counts."
              ) : saveState === "failed" ? (
                <>
                  <span className="text-accent-red">Your result couldn&apos;t be saved.</span>{" "}
                  <button onClick={save} className="text-accent-blue underline">
                    Try saving again
                  </button>
                </>
              ) : saveState === "saved" ? (
                "Saved. The map now shows how well you know this."
              ) : (
                "Saving your result..."
              )}
            </p>

            <div className="flex gap-3 justify-center">
              <button
                onClick={handleRestart}
                disabled={!isPractice && saveState !== "saved"}
                className="flex items-center gap-2 px-4 py-2 rounded-lg border border-border text-text-secondary hover:text-text-primary hover:border-border-light disabled:opacity-40 transition-colors text-sm"
              >
                <RotateCcw size={14} />
                Try again
              </button>
              <button
                onClick={onClose}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-accent-blue/20 border border-accent-blue/30 text-accent-blue hover:bg-accent-blue/30 transition-colors text-sm"
              >
                <Trophy size={14} />
                Done
              </button>
            </div>
          </div>
        ) : (
          /* Question screen */
          <div className="px-5 py-5 overflow-y-auto">
            {/* Progress bar */}
            <div className="w-full bg-bg-tertiary rounded-full h-1 mb-5">
              <div
                className="h-1 rounded-full bg-accent-blue transition-all duration-300"
                style={{ width: `${((currentIdx + 1) / questions.length) * 100}%` }}
              />
            </div>

            <div className="prose-node text-text-primary font-medium mb-5">
              <Markdown>{current.question}</Markdown>
            </div>

            <div className="space-y-2 mb-5">
              {current.options.map((option, idx) => {
                const isSelected = selectedOption === idx;
                const isCorrectOpt = idx === current.correctIndex;
                let optionClass = "border-border text-text-secondary hover:border-border-light hover:text-text-primary";

                if (answerState !== "unanswered") {
                  if (isCorrectOpt) {
                    optionClass = "border-accent-green bg-accent-green/10 text-accent-green";
                  } else if (isSelected && !isCorrectOpt) {
                    optionClass = "border-accent-red bg-accent-red/10 text-accent-red";
                  } else {
                    optionClass = "border-border text-text-muted opacity-50";
                  }
                } else if (isSelected) {
                  optionClass = "border-accent-blue bg-accent-blue/10 text-text-primary";
                }

                return (
                  <button
                    key={idx}
                    onClick={() => handleSelect(idx)}
                    disabled={answerState !== "unanswered"}
                    className={clsx(
                      "w-full flex items-center gap-3 px-4 py-3 rounded-lg border text-left text-sm transition-all",
                      optionClass,
                      answerState === "unanswered" && "cursor-pointer"
                    )}
                  >
                    <span className="w-5 h-5 rounded-full border border-current flex items-center justify-center text-xs shrink-0">
                      {answerState !== "unanswered" && isCorrectOpt ? (
                        <CheckCircle2 size={14} />
                      ) : answerState !== "unanswered" && isSelected && !isCorrectOpt ? (
                        <XCircle size={14} />
                      ) : (
                        String.fromCharCode(65 + idx)
                      )}
                    </span>
                    <span className="min-w-0 break-words">
                      <Markdown inline>{option}</Markdown>
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Explanation */}
            {answerState !== "unanswered" && (
              <div
                className={clsx(
                  "rounded-lg p-3 mb-4 text-xs leading-relaxed animate-fade-in",
                  answerState === "correct"
                    ? "bg-accent-green/10 border border-accent-green/20 text-accent-green"
                    : "bg-accent-red/10 border border-accent-red/20 text-accent-red"
                )}
              >
                <span className="font-semibold">
                  {answerState === "correct" ? "Correct! " : "Not quite. "}
                </span>
                <Markdown inline>{current.explanation}</Markdown>
              </div>
            )}

            {answerState !== "unanswered" && (
              <button
                onClick={handleNext}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-accent-blue/20 border border-accent-blue/30 text-accent-blue hover:bg-accent-blue/30 transition-colors text-sm font-medium animate-fade-in"
              >
                {currentIdx < questions.length - 1 ? (
                  <>Next question <ChevronRight size={14} /></>
                ) : (
                  <>See results <Trophy size={14} /></>
                )}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
