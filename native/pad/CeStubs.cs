// Lo mínimo de ConsoleEnhancer que pide PadHub.cs (aquí no hay registro ni ajustes de CE).
namespace ConsoleEnhancer {
    static class Log { public static void Write(string s) { } public static void Error(string s, System.Exception e) { } public static void Error(string s) { } }
    static class Config { public static bool AtajosMando = false; }
    static class BotonesCe { public static bool Activo = false; public static string Ayuda(PadKind k, bool s) { return ""; } }
}
