// 같은 합성 응답을 DuskMaple의 C# 규칙으로 해석해 비교 기준 파일을 만든다.
// Memoa 루트에서: dotnet run --project tools/golden
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using Maple;

const string Fixtures = "packages/core/test/fixtures/";
var cases = new SortedDictionary<string, object>(StringComparer.Ordinal);

static object[] Items(TaskItem[] items) => [.. items.Select(t => new { name = t.Name, status = t.Status, done = t.Done })];
void Add(string name, JsonNode response)
{
    var week = Parse.Schedule(response);
    var sales = Crystals.Estimate(week.Bosses, []);
    var progress = week.Progress();
    cases[name] = new
    {
        bosses = Items(week.Bosses),
        monthly = Items(week.Monthly),
        guild = Items(week.Guild),
        quests = Items(week.Quests),
        epic = Items(week.Epic),
        progress = new { cleared = progress.Cleared, total = progress.Total, unknown = progress.Unknown, complete = progress.Complete },
        revenue = sales.Sum(s => s.Share ?? 0),
        unpriced = sales.Count(s => s.Price == null)
    };
}
foreach (var (name, response) in JsonNode.Parse(File.ReadAllText(Fixtures + "schedules.json"))!.AsObject())
    Add(name, response!);
foreach (var (id, record) in JsonNode.Parse(File.ReadAllText("apps/web/src/demo/demo.json"))!["schedules"]!.AsObject())
    Add(id, record!["response"]!);

var start = DateTimeOffset.Parse("2026-12-20T14:59:59Z");
var weeks = Enumerable.Range(0, 60).Select(i => start.AddHours(i * 7)).Append(DateTimeOffset.Parse("2026-12-23T14:59:59Z"))
    .Append(DateTimeOffset.Parse("2026-12-23T15:00:00Z")).ToDictionary(t => t.ToString("yyyy-MM-ddTHH:mm:ssZ"), Crystals.Week);
var json = JsonSerializer.Serialize(new { cases, weeks },
    new JsonSerializerOptions { WriteIndented = true, NewLine = "\n", Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping });
File.WriteAllText(Fixtures + "golden.json", json + "\n");
Console.WriteLine($"{cases.Count} cases, {weeks.Count} weeks");
