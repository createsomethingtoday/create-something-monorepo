// The template grading rubric of webflow.com/templates/grading-rubric.
// Text taken from the live page on 2026-12-22. Changes to the words: two spellings,
// the product name "PageSpeed Insights", sentence case in names, current guideline links.
// "Responsive design" had the same text in two tabs of that page; it is here one time.
// 2026-12-23, review team decision: one PageSpeed score range per level for all four metrics
// (51-70, 71-89, 90-100), and "one round" in the Satisfactory note.

export type RubricLevelKey = 'satisfactory' | 'good' | 'exceptional';
export type RubricRun = string | { text: string; href: string };
export type RubricParagraph = RubricRun[];

export interface RubricCriterion {
  id: string;
  name: string;
  levels: Record<RubricLevelKey, RubricParagraph[]>;
}

export interface RubricGroup {
  id: string;
  name: string;
  criteria: RubricCriterion[];
}

export interface RubricLevel {
  key: RubricLevelKey;
  name: string;
  note: string;
  standard?: boolean;
}

export const RUBRIC_LEVELS: RubricLevel[] = [
  { key: 'satisfactory', name: 'Satisfactory', note: 'Eligible for one round of feedback and revision.' },
  {
    key: 'good',
    name: 'Good',
    note: 'The standard a template must meet. A template that does not meet it after 2 rounds of feedback may be rejected.',
    standard: true,
  },
  { key: 'exceptional', name: 'Exceptional', note: 'Above the standard.' },
];

export const RUBRIC_GROUPS: RubricGroup[] = [
  {
    "id": "group-overall",
    "name": "Overall",
    "criteria": [
      {
        "id": "overall-user-experience",
        "name": "Overall user experience",
        "levels": {
          "satisfactory": [
            [
              "The UX serves its purpose, despite lacking some ",
              {
                "text": "visual design best practices",
                "href": "https://webflow.com/blog/web-design-principles"
              },
              ". It is usable, though not 100% intuitive."
            ],
            [
              "Typography, legibility adhere to ",
              {
                "text": "submission guidelines",
                "href": "https://webflow.com/templates/submission-guidelines#design-systems-07"
              },
              ". Overall the template might feel a bit dated, not adhering to modern trends."
            ]
          ],
          "good": [
            [
              "The UX feels better-than-average, it lures the user in aesthetically and is free of elements that confuse, strain, or distract. It has a strong command of ",
              {
                "text": "visual design best practices",
                "href": "https://webflow.com/blog/web-design-principles"
              },
              ". It feels on-trend."
            ]
          ],
          "exceptional": [
            [
              "The UX is purely delightful. The aesthetics lure the user in and incorporate an innovative “wow factor” or two without creating confusion, strain or distractions. It shows mastery of ",
              {
                "text": "visual design best practices",
                "href": "https://webflow.com/blog/web-design-principles"
              },
              ". Feels original, has potential to set trends."
            ]
          ]
        }
      }
    ]
  },
  {
    "id": "group-design-quality",
    "name": "Design quality",
    "criteria": [
      {
        "id": "graphic-design",
        "name": "Graphic design",
        "levels": {
          "satisfactory": [
            [
              "The visuals may lack originality, and/or technical quality (low res), branding best practices (maintaining stylistic consistency, while implementing variety), and may seem dated, but are mostly relevant and strategically placed. They add either aesthetic or informational value, though can get distracting or confusing at times. Needs to put more effort into the application of ",
              {
                "text": "visual design principles",
                "href": "https://webflow.com/blog/essential-visual-design-principles-for-web-designers"
              },
              "."
            ]
          ],
          "good": [
            [
              "The visuals may lack innovation but are still high-quality, relevant, aesthetically pleasing, and are strategically placed. Cohesive branding is there. They add both aesthetic and informational value. There is room for improvement with 1 or 2 ",
              {
                "text": "visual design principles",
                "href": "https://webflow.com/blog/essential-visual-design-principles-for-web-designers"
              },
              "."
            ]
          ],
          "exceptional": [
            [
              "The website entices the user with high-quality, innovative, stunning visuals. Graphics add both aesthetic and informational value. Site demonstrates mastery of ",
              {
                "text": "visual design principles",
                "href": "https://webflow.com/blog/essential-visual-design-principles-for-web-designers"
              },
              "."
            ]
          ]
        }
      },
      {
        "id": "typography",
        "name": "Typography",
        "levels": {
          "satisfactory": [
            [
              "Typography, is legible/readable but may need to implement better hierarchy, falls short of some ",
              {
                "text": "submission guidelines",
                "href": "https://webflow.com/templates/submission-guidelines#design-systems-07"
              }
            ]
          ],
          "good": [
            [
              "Typography, is legible/readable, uses good hierarchy, and meets ",
              {
                "text": "submission guidelines",
                "href": "https://webflow.com/templates/submission-guidelines#design-systems-07"
              },
              ", though there may be room for improvement."
            ]
          ],
          "exceptional": [
            [
              "Typography, is legible/readable, hierarchy is implemented perfectly, and meets all ",
              {
                "text": "submission guidelines",
                "href": "https://webflow.com/templates/submission-guidelines#design-systems-07"
              }
            ]
          ]
        }
      },
      {
        "id": "interaction-design",
        "name": "Interaction design",
        "levels": {
          "satisfactory": [
            [
              "Interactions serve either a functional or aesthetic purpose but are superfluous in some areas, at times distract more than engage, create some ",
              {
                "text": "cognitive overload",
                "href": "https://www.interaction-design.org/literature/topics/cognitive-load#:~:text=If%20users%20find%20interaction%20with,cognitive%20load%20to%20a%20minimum."
              },
              ", and while they are mostly intuitive, there are areas where they don't follow web conventions and thus do not behave as-expected."
            ]
          ],
          "good": [
            [
              "Interactions might not create a memorable brand experience, but they do help direct the user, and promote information processing, i.e., they reduce, rather than add to cognitive load"
            ]
          ],
          "exceptional": [
            [
              "Interactions are treated as ",
              {
                "text": "brand attributes",
                "href": "https://www.nngroup.com/articles/interaction-branding/"
              },
              " with personality, follow a pleasant cadence, and at the same time, promote information processing i.e., they reduce, rather than add to ",
              {
                "text": "cognitive load",
                "href": "https://www.interaction-design.org/literature/topics/cognitive-load#:~:text=If%20users%20find%20interaction%20with,cognitive%20load%20to%20a%20minimum."
              },
              "."
            ]
          ]
        }
      }
    ]
  },
  {
    "id": "group-layout-and-structure",
    "name": "Layout and structure",
    "criteria": [
      {
        "id": "hierarchy",
        "name": "Hierarchy",
        "levels": {
          "satisfactory": [
            [
              "Fully processing information on the site takes some effort. Placement and composition of several elements, could be improved to promote ",
              {
                "text": "visual hierarchy",
                "href": "https://webflow.com/blog/visual-hierarchy"
              },
              ". Content aligns with the primary tag (i.e., food photos for a restaurant site) and information architecture makes sense."
            ]
          ],
          "good": [
            [
              "Fully processing information on the site feels easy. Placement and composition of some elements could be improved to promote ",
              {
                "text": "visual hierarchy",
                "href": "https://webflow.com/blog/visual-hierarchy"
              },
              ". Content aligns with the primary tag, and there is clear intention behind the information architecture."
            ]
          ],
          "exceptional": [
            [
              "The design clearly empathizes with the end user and their goals. Users stay engaged with thoughtful ",
              {
                "text": "information architecture",
                "href": "https://blog.hubspot.com/website/information-architecture"
              },
              ". Fully processing information on the site feels effortless, even fun."
            ],
            [
              {
                "text": "Visual hierarchy",
                "href": "https://webflow.com/blog/visual-hierarchy"
              },
              " is impeccable."
            ]
          ]
        }
      },
      {
        "id": "layout-design-quality",
        "name": "Layout design quality",
        "levels": {
          "satisfactory": [
            [
              "Nearly all layout requirements from ",
              {
                "text": "submission guidelines",
                "href": "https://webflow.com/templates/submission-guidelines#layout-and-content"
              },
              " have been implemented."
            ],
            [
              "Website layout may appear crammed or cluttered and needs better organization. May lack originality and/or variety. ",
              {
                "text": "Gestalt web design principles",
                "href": "https://webflow.com/blog/gestalt-principles-of-design"
              },
              " are lacking in glaring ways."
            ]
          ],
          "good": [
            [
              "Layout requirements from ",
              {
                "text": "submission guidelines",
                "href": "https://webflow.com/templates/submission-guidelines#layout-and-content"
              },
              " have been implemented."
            ],
            [
              "Website layouts have good variety from page to page, consistent spacing, and do not appear crammed or cluttered. Website consistently adheres to ",
              {
                "text": "Gestalt web design principles",
                "href": "https://webflow.com/blog/gestalt-principles-of-design"
              },
              "."
            ]
          ],
          "exceptional": [
            [
              "Layout requirements from ",
              {
                "text": "submission guidelines",
                "href": "https://webflow.com/templates/submission-guidelines#layout-and-content"
              },
              " have been implemented"
            ],
            [
              "Everything is functional and behaves as-expected. Key elements are laid out in a way that demonstrates mastery of ",
              {
                "text": "Gestalt web design principles",
                "href": "https://webflow.com/blog/gestalt-principles-of-design"
              },
              "."
            ]
          ]
        }
      },
      {
        "id": "responsive-design",
        "name": "Responsive design",
        "levels": {
          "satisfactory": [
            [
              "Site is fully responsive with a minimal number of bugs to resolve on different screen sizes."
            ]
          ],
          "good": [
            [
              "Site is fully responsive with no more than 2 bugs to resolve on different screen sizes."
            ]
          ],
          "exceptional": [
            [
              "Site is fully responsive with no bugs or other visual hierarchy issues to resolve on different screen sizes."
            ]
          ]
        }
      }
    ]
  },
  {
    "id": "group-functionality",
    "name": "Functionality",
    "criteria": [
      {
        "id": "conversion-best-practices",
        "name": "Conversion best practices",
        "levels": {
          "satisfactory": [
            [
              "Better implementation of ",
              {
                "text": "conversion centered design",
                "href": "https://webflow.com/blog/conversion-centered-design"
              },
              " is needed. Action items (i.e. CTA buttons, carts, form fills, etc.) are not immediately obvious to the user, but are not hard to find with some minimal effort."
            ]
          ],
          "good": [
            [
              "The template has good implementation of ",
              {
                "text": "conversion-centered design",
                "href": "https://webflow.com/blog/conversion-centered-design"
              },
              ". Template makes it easy to convert without the need to dig at all. Action items (i.e. CTA buttons, carts, form fills, etc.) are ubiquitous, placed in high-traffic locations such as the nav menu or homepage hero, stand out, and repeat appropriately throughout the site. There is some room for improvement in the user journey to make converting even easier."
            ]
          ],
          "exceptional": [
            [
              "Template expertly implements ",
              {
                "text": "conversion-centered design",
                "href": "https://webflow.com/blog/conversion-centered-design"
              },
              ". For example, if the goal is to direct the end-user to a contact page, the user journey will be designed with that in mind, making it effortless for the user to get there.In addition to flawless strategic placement of calls to action, the template takes persuasion into consideration. For example, it creates intentional spaces for the customer to establish credibility, lure, objection-handling (where relevant), social proof, ease-of-use, results data (where relevant) for whatever products and/or services their website exists to promote."
            ]
          ]
        }
      },
      {
        "id": "site-optimization",
        "name": "Site optimization",
        "levels": {
          "satisfactory": [
            [
              "SEO score of 51-70 on ",
              {
                "text": "PageSpeed Insights",
                "href": "https://pagespeed.web.dev/"
              }
            ],
            [
              "Performance score of 51-70 on ",
              {
                "text": "PageSpeed Insights",
                "href": "https://pagespeed.web.dev/"
              }
            ],
            [
              "Best practices score of 51-70 on ",
              {
                "text": "PageSpeed Insights",
                "href": "https://pagespeed.web.dev/"
              }
            ]
          ],
          "good": [
            [
              "SEO score of 71-89 on ",
              {
                "text": "PageSpeed Insights",
                "href": "https://pagespeed.web.dev/"
              }
            ],
            [
              "Performance score of 71-89 on ",
              {
                "text": "PageSpeed Insights",
                "href": "https://pagespeed.web.dev/"
              }
            ],
            [
              "Best practices score of 71-89 on ",
              {
                "text": "PageSpeed Insights",
                "href": "https://pagespeed.web.dev/"
              }
            ]
          ],
          "exceptional": [
            [
              "SEO score of 90-100 on ",
              {
                "text": "PageSpeed Insights",
                "href": "https://pagespeed.web.dev/"
              }
            ],
            [
              "Performance score of 90-100 on ",
              {
                "text": "PageSpeed Insights",
                "href": "https://pagespeed.web.dev/"
              }
            ],
            [
              "Best practices score of 90-100 on ",
              {
                "text": "PageSpeed Insights",
                "href": "https://pagespeed.web.dev/"
              }
            ]
          ]
        }
      },
      {
        "id": "accessibility",
        "name": "Accessibility",
        "levels": {
          "satisfactory": [
            [
              "Accessibility score of 51-70 on ",
              {
                "text": "PageSpeed Insights",
                "href": "https://pagespeed.web.dev/"
              }
            ],
            [
              "Resource for designers: ",
              {
                "text": "Webflow accessibility checklist",
                "href": "https://webflow.com/accessibility/checklist"
              }
            ]
          ],
          "good": [
            [
              "Accessibility score of 71-89 on ",
              {
                "text": "PageSpeed Insights",
                "href": "https://pagespeed.web.dev/"
              }
            ],
            [
              "Resource for designers: ",
              {
                "text": "Webflow accessibility checklist",
                "href": "https://webflow.com/accessibility/checklist"
              }
            ]
          ],
          "exceptional": [
            [
              "High legibility, passing contrast ratios. Button & link names are unique & meaningful. ",
              {
                "text": "Accessibility-centered design",
                "href": "https://webflow.com/blog/visual-design-with-web-accessibility"
              },
              " is evident. Near total adherence to ",
              {
                "text": "Webflow accessibility checklist",
                "href": "https://webflow.com/accessibility/checklist"
              },
              "."
            ],
            [
              "Accessibility score of 90-100 on ",
              {
                "text": "PageSpeed Insights",
                "href": "https://pagespeed.web.dev/"
              }
            ]
          ]
        }
      }
    ]
  }
];

export const rubricCriterionIds = (): string[] => RUBRIC_GROUPS.flatMap((group) => group.criteria.map((criterion) => criterion.id));
