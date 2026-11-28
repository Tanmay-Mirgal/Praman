// Seed question bank for the Mock Drive. Each entry: [topic, question, options, answerIndex].
type Apt = [string, string, string[], number];

export const APTITUDE: Apt[] = [
  // Quantitative
  ["quant", "A train 120 m long passes a pole in 6 s. Its speed in km/h is:", ["60", "72", "80", "90"], 1],
  ["quant", "If 20% of a number is 45, the number is:", ["180", "200", "225", "250"], 2],
  ["quant", "The average of 5 numbers is 18. Four of them sum to 70. The fifth is:", ["18", "20", "22", "25"], 1],
  ["quant", "A shopkeeper marks a price 25% above cost and gives 20% discount. Profit %:", ["0", "5", "10", "15"], 0],
  ["quant", "Simple interest on Rs 2000 at 5% per year for 3 years is:", ["200", "250", "300", "350"], 2],
  ["quant", "Two pipes fill a tank in 10 h and 15 h. Together they take:", ["5 h", "6 h", "7.5 h", "12.5 h"], 1],
  ["quant", "The LCM of 12 and 18 is:", ["24", "36", "48", "72"], 1],
  ["quant", "Ratio of boys to girls is 3:2 in a class of 40. Girls are:", ["12", "14", "16", "18"], 2],
  ["quant", "A can do a job in 12 days, B in 24 days. Together, in how many days?", ["6", "8", "9", "10"], 1],
  ["quant", "What is 15% of 15% of 2000?", ["30", "35", "45", "60"], 2],
  ["quant", "Probability of getting a sum of 7 with two fair dice:", ["1/12", "1/9", "1/6", "5/36"], 2],
  ["quant", "If x + 1/x = 3, then x^2 + 1/x^2 equals:", ["5", "7", "9", "11"], 1],
  // Logical reasoning
  ["logical", "Series: 2, 6, 12, 20, 30, ?", ["40", "42", "44", "46"], 1],
  ["logical", "All roses are flowers. Some flowers fade. Which must be true?", ["All roses fade", "Some roses fade", "Roses are flowers", "No rose fades"], 2],
  ["logical", "If CAT = 24 and DOG = 26 (sum of letter positions), then BAT = ?", ["22", "23", "24", "25"], 1],
  ["logical", "A is B's sister. B is C's father. How is A related to C?", ["Mother", "Aunt", "Sister", "Cousin"], 1],
  ["logical", "Find the odd one out: 16, 25, 36, 48, 64", ["25", "36", "48", "64"], 2],
  ["logical", "Series: 1, 1, 2, 3, 5, 8, ?", ["11", "12", "13", "15"], 2],
  ["logical", "Facing north, you turn right, then right again. You now face:", ["North", "East", "South", "West"], 2],
  ["logical", "If all Bs are Cs and no C is D, then:", ["Some B is D", "No B is D", "All D are B", "Some C is B and D"], 1],
  ["logical", "Mirror image of 2:45 on a clock reads:", ["9:15", "9:45", "10:15", "8:15"], 0],
  ["logical", "Statement: Only students with ID may enter. Rahul entered. Conclusion:", ["Rahul has an ID", "Rahul is a teacher", "Rahul has no ID", "No conclusion"], 0],
  ["logical", "Series: AZ, BY, CX, ?", ["DW", "DV", "EW", "CW"], 0],
  ["logical", "Five people sit in a row. P is left of Q, Q is left of R. Who is surely not at the right end?", ["P", "R", "Q", "None"], 0],
  // Verbal
  ["verbal", "Choose the correct word: The committee ___ its decision yesterday.", ["announce", "announced", "announcing", "announces"], 1],
  ["verbal", "Synonym of 'meticulous':", ["careless", "thorough", "quick", "rude"], 1],
  ["verbal", "Antonym of 'scarce':", ["rare", "plentiful", "tiny", "costly"], 1],
  ["verbal", "Fill in: Neither of the answers ___ correct.", ["are", "were", "is", "be"], 2],
  ["verbal", "Pick the correctly spelled word:", ["Accomodate", "Acommodate", "Accommodate", "Acomodate"], 2],
  ["verbal", "'Break the ice' means:", ["Start a conversation", "Damage something", "Feel cold", "End a meeting"], 0],
  ["verbal", "Choose the right preposition: She is good ___ mathematics.", ["in", "at", "on", "for"], 1],
  ["verbal", "Identify the error: 'He don't like coffee.'", ["He", "don't", "like", "No error"], 1],
  ["verbal", "One word for 'a person who speaks many languages':", ["Polyglot", "Linguist", "Orator", "Bilingual"], 0],
  ["verbal", "Rearrange: (P) quickly (Q) ran (R) he (S) home", ["RQSP", "SPRQ", "PQRS", "QPSR"], 0],
  ["verbal", "Meaning of 'ephemeral':", ["Lasting forever", "Short-lived", "Very large", "Hidden"], 1],
  ["verbal", "Choose the passive form of 'They built a bridge.'", ["A bridge built them", "A bridge was built by them", "A bridge is built them", "They were built a bridge"], 1],
  // SQL / databases
  ["sql", "Which SQL clause filters groups after aggregation?", ["WHERE", "HAVING", "GROUP BY", "ORDER BY"], 1],
  ["sql", "Which join returns all rows from the left table even without a match?", ["INNER JOIN", "LEFT JOIN", "CROSS JOIN", "SELF JOIN"], 1],
  ["sql", "A primary key must be:", ["Unique and not null", "Unique only", "Not null only", "A number"], 0],
  ["sql", "What does an index mainly improve?", ["Insert speed", "Read/lookup speed", "Disk usage", "Backup time"], 1],
  ["sql", "Which normal form removes partial dependency on a composite key?", ["1NF", "2NF", "3NF", "BCNF"], 1],
  ["sql", "COUNT(*) vs COUNT(col): the difference is that COUNT(col)", ["Ignores NULLs", "Counts NULLs", "Sums values", "Needs GROUP BY"], 0],
  ["sql", "ACID: the 'I' stands for:", ["Integrity", "Isolation", "Indexing", "Idempotence"], 1],
  ["sql", "Which statement removes all rows and cannot be rolled back in most engines?", ["DELETE", "TRUNCATE", "DROP ROW", "REMOVE"], 1],
  ["sql", "A foreign key enforces:", ["Row ordering", "Referential integrity", "Faster joins", "Encryption"], 1],
  ["sql", "SELECT DISTINCT is used to:", ["Sort rows", "Remove duplicate rows", "Join tables", "Limit rows"], 1],
  ["sql", "Which is NOT a SQL aggregate function?", ["AVG", "MAX", "ROUND_ALL", "SUM"], 2],
  ["sql", "A transaction that fails midway should:", ["Commit partial work", "Rollback", "Ignore the error", "Restart the server"], 1],
];

export interface MachineSeed {
  topic: string;
  text: string;
  fnName: string;
  starter: string;
  tests: Array<{ args: unknown[]; expected: unknown }>;
}

export const MACHINE: MachineSeed[] = [
  {
    topic: "arrays",
    text: "Write sumEven(nums) that returns the sum of the even numbers in an array.",
    fnName: "sumEven",
    starter: "function sumEven(nums) {\n  // your code\n}",
    tests: [
      { args: [[1, 2, 3, 4]], expected: 6 },
      { args: [[]], expected: 0 },
      { args: [[7, 9]], expected: 0 },
      { args: [[10, -2, 5]], expected: 8 },
    ],
  },
  {
    topic: "strings",
    text: "Write isPalindrome(s) that ignores case and non-alphanumeric characters.",
    fnName: "isPalindrome",
    starter: "function isPalindrome(s) {\n  // your code\n}",
    tests: [
      { args: ["A man, a plan, a canal: Panama"], expected: true },
      { args: ["hello"], expected: false },
      { args: [""], expected: true },
      { args: ["No 'x' in Nixon"], expected: true },
    ],
  },
  {
    topic: "hashing",
    text: "Write twoSum(nums, target) returning the indices [i, j] (i < j) of the two numbers that add up to target, or [] if none.",
    fnName: "twoSum",
    starter: "function twoSum(nums, target) {\n  // your code\n}",
    tests: [
      { args: [[2, 7, 11, 15], 9], expected: [0, 1] },
      { args: [[3, 2, 4], 6], expected: [1, 2] },
      { args: [[1, 2], 10], expected: [] },
    ],
  },
  {
    topic: "recursion",
    text: "Write fib(n) returning the n-th Fibonacci number (fib(0)=0, fib(1)=1).",
    fnName: "fib",
    starter: "function fib(n) {\n  // your code\n}",
    tests: [
      { args: [0], expected: 0 },
      { args: [1], expected: 1 },
      { args: [10], expected: 55 },
      { args: [20], expected: 6765 },
    ],
  },
  {
    topic: "sorting",
    text: "Write mergeSorted(a, b) that merges two sorted arrays into one sorted array.",
    fnName: "mergeSorted",
    starter: "function mergeSorted(a, b) {\n  // your code\n}",
    tests: [
      { args: [[1, 3, 5], [2, 4, 6]], expected: [1, 2, 3, 4, 5, 6] },
      { args: [[], [1]], expected: [1] },
      { args: [[1, 1], [1]], expected: [1, 1, 1] },
    ],
  },
  {
    topic: "stacks",
    text: "Write validParens(s) that returns true if brackets ()[]{} in the string are balanced and properly nested.",
    fnName: "validParens",
    starter: "function validParens(s) {\n  // your code\n}",
    tests: [
      { args: ["()[]{}"], expected: true },
      { args: ["(]"], expected: false },
      { args: ["{[()]}"], expected: true },
      { args: ["(("], expected: false },
    ],
  },
];
