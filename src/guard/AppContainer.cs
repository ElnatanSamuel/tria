// Built with the Windows .NET Framework compiler. Only the disposable copy
// receives ACL entries. No ACL on a user's source tree or profile is changed.
using System;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.AccessControl;
using System.Security.Principal;
using System.Text;
using System.ComponentModel;

class Guard {
    [StructLayout(LayoutKind.Sequential)]
    struct Caps {public IntPtr sid, list; public int count, reserved;}
    [StructLayout(LayoutKind.Sequential)]
    struct Startup {
        public int size;
        public IntPtr reserved, desktop, title;
        public int x,y,width,height,cols,rows,fill,flags;
        public short show, padding;
        public IntPtr data, input, output, error, attributes;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct ProcessInfo {public IntPtr process, thread; public int pid, tid;}
    [DllImport("userenv.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
    static extern int CreateAppContainerProfile(string name,string display,string description,IntPtr caps,int count,out IntPtr sid);
    [DllImport("userenv.dll", CharSet=CharSet.Unicode, ExactSpelling=true)]
    static extern int DeleteAppContainerProfile(string name);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool InitializeProcThreadAttributeList(IntPtr list,int count,int flags,ref IntPtr size);
    [DllImport("kernel32.dll",SetLastError=true)]
    static extern bool UpdateProcThreadAttribute(IntPtr list,int flags,IntPtr key,IntPtr value,IntPtr size,IntPtr prev,IntPtr returned);
    [DllImport("kernel32.dll",SetLastError=true,CharSet=CharSet.Unicode)]
    static extern bool CreateProcessW(string app,StringBuilder args,IntPtr ps,IntPtr ts,bool inherit,int flags,IntPtr env,string cwd,ref Startup startup,out ProcessInfo process);
    [DllImport("kernel32.dll")] static extern IntPtr GetStdHandle(int id);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool SetHandleInformation(IntPtr h,int mask,int flags);
    [DllImport("kernel32.dll")] static extern uint WaitForSingleObject(IntPtr h,uint ms);
    [DllImport("kernel32.dll")] static extern bool GetExitCodeProcess(IntPtr h,out int code);
    static void Check(bool ok) {if(!ok)throw new Win32Exception(Marshal.GetLastWin32Error());}
    static void Grant(string dir, SecurityIdentifier id, FileSystemRights rights) {
        var acl=Directory.GetAccessControl(dir);
        acl.AddAccessRule(new FileSystemAccessRule(id,rights,
            InheritanceFlags.ContainerInherit|InheritanceFlags.ObjectInherit,PropagationFlags.None,AccessControlType.Allow));
        Directory.SetAccessControl(dir,acl);
    }
    static string Quote(string arg) {
        var s=new StringBuilder("\"");
        int n=0;
        foreach(char c in arg){
            if(c=='\\'){n++;continue;}
            s.Append('\\',c=='"'?2*n+1:n); n=0; s.Append(c);
        }
        return s.Append('\\',2*n).Append('"').ToString();
    }
    static int Main(string[] args){
        string name="Tria.Read."+Guid.NewGuid().ToString("N");
        bool created=false;
        try {
            var caps=new Caps();
            Marshal.ThrowExceptionForHR(CreateAppContainerProfile(name,name,"Tria read-only task",IntPtr.Zero,0,out caps.sid));
            created=true;
            var sid=new SecurityIdentifier(caps.sid);
            string root=args[0];
            Grant(root,sid,FileSystemRights.ReadAndExecute);
            Grant(Path.Combine(root,"scratch"),sid,FileSystemRights.Modify);
            // internetClient only, no private network or library capabilities.
            var network=new SecurityIdentifier("S-1-15-3-1");
            var bytes=new byte[network.BinaryLength]; network.GetBinaryForm(bytes,0);
            var ptr=Marshal.AllocHGlobal(bytes.Length); Marshal.Copy(bytes,0,ptr,bytes.Length);
            caps.list=Marshal.AllocHGlobal(IntPtr.Size*2);
            Marshal.WriteIntPtr(caps.list,ptr); Marshal.WriteInt32(caps.list,IntPtr.Size,4); caps.count=1;
            var info=new Startup();
            info.size=Marshal.SizeOf(info);info.flags=0x100;
            info.input=GetStdHandle(-10);info.output=GetStdHandle(-11);info.error=GetStdHandle(-12);
            foreach(var handle in new[]{info.input,info.output,info.error}) Check(SetHandleInformation(handle,1,1));
            IntPtr size=IntPtr.Zero;
            InitializeProcThreadAttributeList(IntPtr.Zero,1,0,ref size);
            info.attributes=Marshal.AllocHGlobal(size);
            Check(InitializeProcThreadAttributeList(info.attributes,1,0,ref size));
            int len=Marshal.SizeOf(caps);
            var capPtr=Marshal.AllocHGlobal(len);
            Marshal.StructureToPtr(caps,capPtr,false);
            Check(UpdateProcThreadAttribute(info.attributes,0,new IntPtr(0x20009),capPtr,new IntPtr(len),IntPtr.Zero,IntPtr.Zero));
            var line=new StringBuilder();
            for(int i=1;i<args.Length;i++){if(i>1)line.Append(' ');line.Append(Quote(args[i]));}
            ProcessInfo child;
            if(!File.Exists(args[1])) throw new FileNotFoundException("Missing restricted executable",args[1]);
            Check(CreateProcessW(args[1],line,IntPtr.Zero,IntPtr.Zero,true,0x08080000,IntPtr.Zero,Environment.CurrentDirectory,ref info,out child));
            WaitForSingleObject(child.process,0xffffffff);
            int code;Check(GetExitCodeProcess(child.process,out code));return code;
        } catch(Exception e){Console.Error.WriteLine("AppContainer read-only launch failed: "+e);return 125;}
        finally { if(created) DeleteAppContainerProfile(name); }
    }
}
