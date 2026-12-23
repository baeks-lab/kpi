// 수집 결과 형식 — schema/collect-result.schema.json 과 1:1로 맞춘다.
// 형식을 바꿀 때는 schema, packages/core/src/types.ts, 이 파일을 함께 바꾼다.
// 수집기는 PDM 값을 문자열 그대로 담는다. 해석·계산은 packages/core 가 한다.

using System.Collections.Generic;
using System.Text.Json.Serialization;

namespace SolkoKpi.Collector;

public sealed class CollectResult
{
    [JsonPropertyName("schemaVersion")] public string SchemaVersion { get; init; } = "1.0";
    [JsonPropertyName("collectedAt")] public string CollectedAt { get; set; } = "";   // ISO 8601, 시간대 포함
    [JsonPropertyName("durationMs")] public long DurationMs { get; set; }
    [JsonPropertyName("vault")] public string Vault { get; set; } = "";
    [JsonPropertyName("cardList")] public CardList CardList { get; set; } = new();
    [JsonPropertyName("folders")] public List<CollectedFolder> Folders { get; set; } = new();
    [JsonPropertyName("warnings")] public List<string> Warnings { get; set; } = new();
}

public sealed class CardList
{
    [JsonPropertyName("source")] public string Source { get; set; } = "pdm";        // "pdm" | "file"
    [JsonPropertyName("items")] public List<CardListItem> Items { get; set; } = new();
}

public sealed class CardListItem
{
    [JsonPropertyName("key")] public string Key { get; set; } = "";                  // KPI1~KPI4
    [JsonPropertyName("name")] public string? Name { get; set; }
    [JsonPropertyName("unit")] public string? Unit { get; set; }
    [JsonPropertyName("before")] public string? Before { get; set; }
    [JsonPropertyName("target")] public string? Target { get; set; }
    [JsonPropertyName("weight")] public string? Weight { get; set; }
    [JsonPropertyName("extensions")] public string? Extensions { get; set; }
}

public sealed class CollectedFolder
{
    [JsonPropertyName("folderId")] public int FolderId { get; set; }
    [JsonPropertyName("path")] public string Path { get; set; } = "";
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("nestedUnder")] public int? NestedUnder { get; set; }          // 상위 KPI 폴더 ID
    [JsonPropertyName("variables")] public FolderVariables Variables { get; set; } = new();
    [JsonPropertyName("files")] public List<CollectedFile> Files { get; set; } = new(); // 최상위 KPI 폴더만
}

public sealed class FolderVariables
{
    [JsonPropertyName("projectNo")] public string? ProjectNo { get; set; }
    [JsonPropertyName("projectName")] public string? ProjectName { get; set; }
    [JsonPropertyName("startDate")] public string? StartDate { get; set; }
    [JsonPropertyName("finishDate")] public string? FinishDate { get; set; }
    [JsonPropertyName("targetDate")] public string? TargetDate { get; set; }
    [JsonPropertyName("cost")] public string? Cost { get; set; }
}

public sealed class CollectedFile
{
    [JsonPropertyName("fileId")] public int FileId { get; set; }
    [JsonPropertyName("name")] public string Name { get; set; } = "";
    [JsonPropertyName("folderPath")] public string FolderPath { get; set; } = "";
    [JsonPropertyName("revisions")] public List<string> Revisions { get; set; } = new(); // 승인 리비전, 오래된 순
}

/// <summary>로그인 허용 그룹 구성원 — data/kpi-group.json (packages/core GroupMembers)</summary>
public sealed class GroupMembers
{
    [JsonPropertyName("group")] public string Group { get; set; } = "";
    [JsonPropertyName("at")] public string At { get; set; } = "";
    [JsonPropertyName("found")] public bool Found { get; set; }
    [JsonPropertyName("members")] public List<GroupMember> Members { get; set; } = new();
}

public sealed class GroupMember
{
    [JsonPropertyName("user")] public string User { get; set; } = "";
    [JsonPropertyName("fullName")] public string? FullName { get; set; }
}

/// <summary>수집 상태 — data/collect-status.json (서버 store.ts가 읽음)</summary>
public sealed class CollectStatusFile
{
    [JsonPropertyName("ok")] public bool Ok { get; set; }
    [JsonPropertyName("at")] public string At { get; set; } = "";
    [JsonPropertyName("message")] public string? Message { get; set; }
}
