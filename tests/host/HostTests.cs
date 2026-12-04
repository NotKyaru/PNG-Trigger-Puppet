using Xunit;
using System.Text;
using System.Text.Json.Nodes;

namespace PNGTriggerPuppet.Tests;

// Host checks that need no window, input or microphone: request validation, key mapping and storage.
public class ValidationTests
{
    [Theory]
    [InlineData("model.json", true)]
    [InlineData("eye-2 (copy).png", true)]
    [InlineData("..\\evil.png", false)]
    [InlineData("a/b.png", false)]
    [InlineData(".hidden.png", false)]
    [InlineData("", false)]
    public void IsPlainName_allows_only_plain_file_names(string name, bool ok) => Assert.Equal(ok, Server.IsPlainName(name));

    [Theory]
    [InlineData("a.PNG", true)]
    [InlineData("a.webp", true)]
    [InlineData("a.svg", false)]
    [InlineData("model.json", false)]
    public void IsImage_knows_the_image_types(string name, bool ok) => Assert.Equal(ok, Server.IsImage(name));

    [Fact]
    public void IsLocal_accepts_only_this_pc()
    {
        // the server isn't started here, so its port is 0
        Assert.True(Server.IsLocal("localhost:0", ""));
        Assert.True(Server.IsLocal("http://127.0.0.1:0", "http://"));
        Assert.False(Server.IsLocal("evil.com", ""));
        Assert.False(Server.IsLocal("http://localhost.evil.com:0", "http://"));
        Assert.False(Server.IsLocal(null, "http://"));
    }

    [Fact]
    public void One_key_drives_every_action_bound_to_it()
    {
        var map = Config.ParseKeyMap(Encoding.UTF8.GetBytes("""{ "keys": { "reload": 82, "reload2": 82, "aim": 2 } }"""));
        Assert.Equal(["reload", "reload2"], map[82]);
        Assert.Equal(["aim"], map[2]);
    }
}

// Storage works on Program.DataDir: each test gets its own empty folder.
public class StorageTests : IDisposable
{
    readonly string dir = Path.Combine(Path.GetTempPath(), "puppet-tests-" + Guid.NewGuid().ToString("N"));

    public StorageTests()
    {
        Program.DataDir = dir;
        Storage.Init();
    }

    public void Dispose() => Directory.Delete(dir, true);

    [Fact]
    public void A_fresh_install_has_the_default_profile_and_no_model()
    {
        Assert.Contains(Storage.Profiles(), p => p.Id == "default");
        Assert.Empty(Storage.Models());
        Assert.False(Storage.HasModel);
    }

    [Fact]
    public void New_model_ids_are_slugs_and_never_collide()
    {
        Assert.Equal("my-cool-model", Storage.NewModelId("My Cool Model!"));
        Assert.Equal("model", Storage.NewModelId("!!!"));
        Directory.CreateDirectory(Path.Combine(Storage.ModelsDir, "meddy"));
        Assert.Equal("meddy-2", Storage.NewModelId("Meddy"));
    }

    [Fact]
    public void A_model_exists_only_with_a_valid_id_and_a_model_json()
    {
        Directory.CreateDirectory(Path.Combine(Storage.ModelsDir, "m"));
        Assert.False(Storage.ModelExists("m"));
        File.WriteAllText(Path.Combine(Storage.ModelsDir, "m", "model.json"), """{ "name": "M" }""");
        Assert.True(Storage.ModelExists("m"));
        Assert.False(Storage.ModelExists("../m"));
        Assert.Equal(("m", "M"), Storage.Models().Single());
    }

    [Fact]
    public void A_name_falls_back_when_missing_blank_or_not_text()
    {
        Assert.Equal("Meddy", Storage.NameOf(JsonNode.Parse("""{ "name": "Meddy" }"""), "x"));
        Assert.Equal("x", Storage.NameOf(JsonNode.Parse("""{ "name": " " }"""), "x"));
        Assert.Equal("x", Storage.NameOf(JsonNode.Parse("""{ "name": 5 }"""), "x"));
        Assert.Equal("x", Storage.NameOf(null, "x"));
    }

    [Fact]
    public void A_safe_write_replaces_the_file_and_leaves_no_temp_file()
    {
        string file = Path.Combine(dir, "a.json");
        Storage.WriteSafely(file, [1]);
        Storage.WriteSafely(file, [2, 3]);
        Assert.Equal([2, 3], File.ReadAllBytes(file));
        Assert.False(File.Exists(file + ".tmp"));
    }
}
