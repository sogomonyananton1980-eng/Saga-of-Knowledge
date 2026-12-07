// Эталонные программы читают stdin. Проверочные ответы определяет сервер курса.
const bodies = {
  languages: 'cout << "C++";',
  aspects: "cout << 8 + 4;",
  main: 'cout << "Hello, Saga!";',
  "type-system": "cout << sizeof(char);",
  integers: "int a, b; cin >> a >> b; cout << a / b << ' ' << a % b;",
  floating: "double a, b; cin >> a >> b; cout << (a + b) / 2;",
  bool: "int x; cin >> x; cout << (x > 0);",
  char: "char ch; cin >> ch; cout << ch - '0' + 1;",
  variables: "int radius; cin >> radius; cout << 2 * radius;",
  stdio: 'int x; scanf("%d", &x); printf("%d", x * x);',
  streams: "int a, b; cin >> a >> b; cout << a + b;",
  format: "double x; cin >> x; cout << fixed << setprecision(2) << x;",
  assign: "int x; cin >> x; x += 10; cout << x;",
  inc: "int x; cin >> x; cout << ++x;",
  casts: "double x; cin >> x; cout << static_cast<int>(x);",
  math: "double x; cin >> x; cout << sqrt(x);",
  random: "int x; cin >> x; cout << x % 10;",
  if: "int x; cin >> x; if (x < 0) x = -x; cout << x;",
  ternary: "int a, b; cin >> a >> b; cout << (a > b ? a : b);",
  switch: `int x; cin >> x;
    switch (x) {
      case 1: cout << "one"; break;
      case 2: cout << "two"; break;
      default: cout << "other";
    }`,
  while: `int n, sum = 0; cin >> n;
    while (n > 0) { sum += n % 10; n /= 10; }
    cout << sum;`,
  sentinel: `int x, sum = 0;
    while (cin >> x && x != 0) sum += x;
    cout << sum;`,
  "do-while": `int n, digits = 0; cin >> n;
    do { ++digits; n /= 10; } while (n > 0);
    cout << digits;`,
  for: `int n, sum = 0; cin >> n;
    for (int i = 1; i <= n; ++i) sum += i;
    cout << sum;`,
  "loop-control": `int n; cin >> n;
    for (int i = 1; i <= n; ++i) {
      if (i % 2 == 0) continue;
      cout << (i == 1 ? "" : " ") << i;
    }`,
  array: "int a[3]; for (int& x : a) cin >> x; cout << a[1];",
  "array-algorithms": "int a[5]; for (int& x : a) cin >> x; cout << *min_element(a, a + 5);",
  matrix: `int a[2][2], sum = 0;
    for (auto& row : a) for (int& x : row) { cin >> x; sum += x; }
    cout << sum;`,
  diagonals: "int a[2][2]; for (auto& row : a) for (int& x : row) cin >> x; cout << a[0][1] + a[1][0];",
  pointers: "int x; cin >> x; int* p = &x; *p += 2; cout << x;",
  "new-delete": "int* p = new int; cin >> *p; cout << 2 * *p; delete p;",
  "dynamic-array": `int n, sum = 0; cin >> n; int* a = new int[n];
    for (int i = 0; i < n; ++i) { cin >> a[i]; sum += a[i]; }
    cout << sum; delete[] a;`,
  "dynamic-matrix": `int n, m; cin >> n >> m;
    vector<vector<int>> matrix(n, vector<int>(m));
    for (auto& row : matrix) for (int& x : row) cin >> x;
    cout << accumulate(matrix.back().begin(), matrix.back().end(), 0);`,
  function: "int a, b; cin >> a >> b; cout << sum(a, b);",
  return: "int n; cin >> n; cout << square(n);",
  "array-param": "int a[5]; for (int& x : a) cin >> x; cout << sum(a, 5);",
  defaults: "int n; cin >> n; cout << sum(n);",
  passing: "int a, b; cin >> a >> b; exchangeValues(a, b); cout << a << ' ' << b;",
  factorial: "int n; cin >> n; cout << factorial(n);",
  fibonacci: "int n; cin >> n; cout << fib(n);",
  string: "string text; getline(cin, text); cout << text.size();",
  "string-edit": "string text; cin >> text; text.erase(0, 1); cout << text;",
  "string-find": `string text, word; cin >> text >> word;
    auto pos = text.find(word);
    if (pos == string::npos) cout << -1; else cout << pos;`,
  struct: "Student student; cin >> student.name >> student.grade; cout << student.grade;",
  union: "Value value; cin >> value.i; cout << value.i;",
  enum: `int code; cin >> code;
    switch (static_cast<Order>(code)) {
      case Order::created: cout << "created"; break;
      case Order::paid: cout << "paid"; break;
      case Order::sent: cout << "sent"; break;
      default: cout << "unknown";
    }`,
  aliases: "using Wide = long long; Wide a, b; cin >> a >> b; cout << a + b;",
  complexity: `int n, count = 0; cin >> n;
    for (int i = 0; i < n; ++i) for (int j = 0; j < n; ++j) ++count;
    cout << count;`
};
const declarations = {
  function: "int sum(int a, int b) { return a + b; }",
  return: "int square(int n) { return n * n; }",
  "array-param": "int sum(const int* a, int n) { return accumulate(a, a + n, 0); }",
  defaults: "int sum(int a, int b = 5) { return a + b; }",
  passing: "void exchangeValues(int& a, int& b) { swap(a, b); }",
  factorial: "long long factorial(int n) { return n < 2 ? 1 : n * factorial(n - 1); }",
  fibonacci: "int fib(int n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }",
  struct: "struct Student { string name; int grade; };",
  union: "union Value { int i; double d; };",
  enum: "enum class Order { created, paid, sent };"
};
const headers = `#include <algorithm>
#include <cmath>
#include <cstdio>
#include <iomanip>
#include <iostream>
#include <numeric>
#include <string>
#include <vector>
using namespace std;`;

export function solutionFor(topic) {
  if (topic.id === "quick-sort") return topic.example.code;
  if (topic.id === "shell") return topic.additionalExamples[0].code;
  if (topic.example.code.includes("void sortData(")) {
    const algorithm = topic.example.code.split("int main(")[0];
    return `${algorithm}int main() {
      int n; cin >> n;
      vector<int> data(n);
      for (int& item : data) cin >> item;
      sortData(data.data(), n);
      for (int i = 0; i < n; ++i) cout << (i ? " " : "") << data[i];
    }`;
  }
  if (!Object.hasOwn(bodies, topic.id)) throw new Error("Нет эталонной программы для " + topic.id);
  return `${headers}\n${declarations[topic.id] || ""}\nint main() {\n    ${bodies[topic.id]}\n}`;
}
