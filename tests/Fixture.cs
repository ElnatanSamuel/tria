// Test-only executable wrapper for the same Node fixture used on Unix.
using System;
using System.Diagnostics;
using System.Reflection;
using System.Text;

class Fixture {
    static string Quote(string arg) {
        var s=new StringBuilder("\"");
        int n=0;
        foreach(char c in arg) {
            if(c=='\\'){n++;continue;}
            s.Append('\\',c=='"'?2*n+1:n);n=0;s.Append(c);
        }
        return s.Append('\\',2*n).Append('"').ToString();
    }
    static int Main(string[] args) {
        var script=Assembly.GetExecutingAssembly().Location+".cjs";
        var start=new ProcessStartInfo("node.exe",Quote(script)+" "+String.Join(" ",Array.ConvertAll(args,Quote)));
        start.UseShellExecute=false;
        using(var p=Process.Start(start)){p.WaitForExit();return p.ExitCode;}
    }
}
