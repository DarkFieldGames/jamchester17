using System;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

// Run by web_build/build.py on its staged copy of the project.
public static class WebGLBuild
{
    static readonly string[] Scenes =
    {
        "Assets/Scenes/menu.unity",
        "Assets/Scenes/level1.unity",
        "Assets/Scenes/level2.unity",
        "Assets/Scenes/level3.unity",
        "Assets/Scenes/level4.unity",
        "Assets/Scenes/menu _end.unity",
        "Assets/Scenes/menu _end_happy.unity",
    };

    public static void Build()
    {
        PlayerSettings.WebGL.compressionFormat = WebGLCompressionFormat.Disabled;
        PlayerSettings.WebGL.exceptionSupport = WebGLExceptionSupport.ExplicitlyThrownExceptionsOnly;
        PlayerSettings.WebGL.template = "APPLICATION:Default";
        var report = BuildPipeline.BuildPlayer(new BuildPlayerOptions
        {
            scenes = Scenes,
            locationPathName = OutputPath(),
            target = BuildTarget.WebGL,
            options = BuildOptions.None,
        });
        if (report.summary.result != BuildResult.Succeeded)
        {
            Debug.LogError("WebGL build failed: " + report.summary.result);
            EditorApplication.Exit(1);
        }
    }

    static string OutputPath()
    {
        var args = Environment.GetCommandLineArgs();
        return args[Array.IndexOf(args, "-webOutput") + 1];
    }
}
