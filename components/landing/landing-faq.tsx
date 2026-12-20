"use client";

import React, { useState } from "react";
import { ChevronDown } from "lucide-react";
import { FAQ_ITEMS } from "@/lib/landing/landing-data";

export function LandingFaq() {
  const [openIndex, setOpenIndex] = useState<number>(0);

  return (
    <div className="ga-faq ga-reveal">
      {FAQ_ITEMS.map((item, idx) => {
        const isOpen = openIndex === idx;
        return (
          <div key={item.question} className={isOpen ? "ga-faq-item open" : "ga-faq-item"}>
            <button
              type="button"
              aria-expanded={isOpen}
              aria-controls={`faq-${idx}`}
              onClick={() => setOpenIndex(isOpen ? -1 : idx)}
            >
              <span>{item.question}</span>
              <ChevronDown
                size={18}
                className={isOpen ? "ga-faq-chevron open" : "ga-faq-chevron"}
                aria-hidden="true"
              />
            </button>
            <div
              id={`faq-${idx}`}
              className={`ga-faq-answer ${isOpen ? "open" : ""}`}
              aria-hidden={!isOpen}
            >
              <div>
                <p>{item.answer}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
